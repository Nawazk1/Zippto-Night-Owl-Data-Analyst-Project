export const ORDER_MONEY_FIELDS = [
  'gmv',
  'discount',
  'delivery_fee',
  'refund_gmv',
  'rider_cost_per_order',
  'net_revenue',
  'basic_cm',
  'final_cm',
]

export function numberValue(value) {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function booleanValue(value) {
  if (value === true || value === false) return value
  if (value === 1 || value === 0) return Boolean(value)
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['true', '1', 'yes'].includes(normalized)) return true
    if (['false', '0', 'no'].includes(normalized)) return false
  }
  return null
}

export function orderDate(row) {
  return String(row.created_ist || row.created_at || row.order_date || '').slice(0, 10)
}

export function countOrders(rows) {
  return rows.reduce((total, row) => total + (row.__aggregate ? numberValue(row.order_count) ?? 0 : 1), 0)
}

export function hydrateAggregate(payload) {
  const dimensionCount = payload.dimensions.length

  return payload.rows.map((values) => {
    const row = Object.fromEntries(payload.dimensions.map((field, index) => [field, values[index] || '']))
    let index = dimensionCount
    row.order_count = values[index++]
    for (const field of payload.sum_fields) row[field] = values[index++]
    for (const field of payload.count_fields) row[`${field}_count`] = values[index++]
    row.refund_count = values[index++]
    row.on_time_count = values[index++]
    row.on_time_known_count = values[index++]
    row.negative_cm_order_count = values[index++]
    row.refund_flag = booleanValue(row.refund_flag)
    row.on_time = booleanValue(row.on_time)
    row.hour = row.hour === '' ? '' : Number(row.hour)
    row.__aggregate = true
    return row
  })
}

export function filterOrders(rows, filters, includeTest = false) {
  return rows.filter((row) => {
    if (!includeTest && booleanValue(row.is_test) === true) return false
    if (filters.startDate || filters.endDate) {
      const date = orderDate(row)
      if (filters.startDate && date && date < filters.startDate) return false
      if (filters.endDate && date && date > filters.endDate) return false
    }
    if (filters.city && row.city !== filters.city) return false
    if (filters.source && row.source_system !== filters.source) return false
    if (filters.timeBand && row.time_band !== filters.timeBand) return false
    if (filters.hour !== '' && String(row.hour ?? '') !== String(filters.hour)) return false
    if (filters.promo && (row.promo_code || '(No promo)') !== filters.promo) return false
    if (filters.refund !== '' && String(booleanValue(row.refund_flag)) !== filters.refund) return false
    if (filters.onTime !== '' && String(booleanValue(row.on_time)) !== filters.onTime) return false
    return true
  })
}

export function sumField(rows, field) {
  return rows.reduce((total, row) => total + (numberValue(row[field]) ?? 0), 0)
}

export function sumRefundMagnitude(rows) {
  return rows.reduce((total, row) => total + Math.abs(numberValue(row.refund_gmv) ?? 0), 0)
}

export function averageField(rows, field) {
  let total = 0
  let count = 0
  for (const row of rows) {
    const value = numberValue(row[field])
    if (row.__aggregate) {
      total += value ?? 0
      count += numberValue(row[`${field}_count`]) ?? 0
      continue
    }
    if (value !== null) {
      total += value
      count += 1
    }
  }
  return count ? total / count : 0
}

export function rateFor(rows, field) {
  let known = 0
  let positive = 0
  for (const row of rows) {
    if (row.__aggregate && field === 'on_time') {
      known += numberValue(row.on_time_known_count) ?? 0
      positive += numberValue(row.on_time_count) ?? 0
      continue
    }
    const value = booleanValue(row[field])
    if (value !== null) {
      known += 1
      if (value) positive += 1
    }
  }
  return known ? positive / known : 0
}

export function groupRows(rows, keyForRow, summarize) {
  const groups = new Map()
  for (const row of rows) {
    const key = keyForRow(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return [...groups.entries()].map(([key, group]) => ({ key, ...summarize(group) }))
}

export function summarizeOrders(rows) {
  const gmv = sumField(rows, 'gmv')
  const netRevenue = sumField(rows, 'net_revenue')
  const finalCm = sumField(rows, 'final_cm')
  const orders = countOrders(rows)
  const refundCount = rows.reduce((count, row) => count + (row.__aggregate ? numberValue(row.refund_count) ?? 0 : booleanValue(row.refund_flag) === true ? 1 : 0), 0)
  return {
    orders,
    gmv,
    netRevenue,
    finalCm,
    averageOrderValue: orders ? gmv / orders : 0,
    cmPercent: gmv ? finalCm / gmv : 0,
    onTimeRate: rateFor(rows, 'on_time'),
    refundRate: orders ? refundCount / orders : 0,
    refundCount,
    refundedGmv: sumRefundMagnitude(rows),
    averageDeliveryMinutes: averageField(rows, 'delivered_minutes'),
    averagePromisedMinutes: averageField(rows, 'promised_minutes'),
  }
}

export function validateData(orderRows, experimentRows) {
  const missing = {}
  const missingExperiment = {}
  const columns = Object.keys(orderRows[0] || {})
  const experimentColumns = Object.keys(experimentRows[0] || {})
  for (const column of columns) {
    missing[column] = orderRows.reduce((count, row) => count + (row[column] === '' || row[column] === null || row[column] === undefined ? 1 : 0), 0)
  }
  for (const column of experimentColumns) {
    missingExperiment[column] = experimentRows.reduce((count, row) => count + (row[column] === '' || row[column] === null || row[column] === undefined ? 1 : 0), 0)
  }
  const inferTypes = (rows, fields) => Object.fromEntries(fields.map((field) => {
    if (['is_test', 'refund_flag', 'on_time'].includes(field)) return [field, 'Boolean']
    if (['created_at', 'created_ist', 'order_date'].includes(field)) return [field, 'Date/time']
    const sample = rows.find((row) => row[field] !== '' && row[field] !== null && row[field] !== undefined)?.[field]
    return [field, typeof sample === 'number' ? 'Number' : 'Text']
  }))

  const seenOrderIds = new Set()
  let duplicateOrderIds = 0
  let invalidDates = 0
  let negativeMoneyValues = 0
  let negativeRefundValues = 0
  let invalidBooleanValues = 0
  let testOrders = 0
  for (const row of orderRows) {
    if (row.order_id) {
      if (seenOrderIds.has(row.order_id)) duplicateOrderIds += 1
      seenOrderIds.add(row.order_id)
    }
    const date = orderDate(row)
    if (!date || Number.isNaN(Date.parse(row.created_ist || row.created_at || row.order_date))) invalidDates += 1
    for (const field of ORDER_MONEY_FIELDS) {
      const value = numberValue(row[field])
      if (value !== null && value < 0) {
        negativeMoneyValues += 1
        if (field === 'refund_gmv') negativeRefundValues += 1
      }
    }
    for (const field of ['is_test', 'refund_flag', 'on_time']) {
      if (row[field] !== '' && row[field] !== null && row[field] !== undefined && booleanValue(row[field]) === null) {
        invalidBooleanValues += 1
      }
    }
    if (booleanValue(row.is_test) === true) testOrders += 1
  }

  let experimentInvalidDates = 0
  let negativeExperimentMoneyValues = 0
  for (const row of experimentRows) {
    const date = row.order_date || row.created_ist || row.created_at
    if (!date || Number.isNaN(Date.parse(date))) experimentInvalidDates += 1
    for (const field of ['gmv', 'discount', 'delivery_fee', 'refund_gmv', 'rider_cost_per_order', 'net_revenue', 'basic_cm', 'store_cost_per_order', 'final_cm']) {
      const value = numberValue(row[field])
      if (value !== null && value < 0) negativeExperimentMoneyValues += 1
    }
    for (const field of ['is_test', 'refund_flag', 'on_time']) {
      if (row[field] !== '' && row[field] !== null && row[field] !== undefined && booleanValue(row[field]) === null) {
        invalidBooleanValues += 1
      }
    }
  }

  const orderIds = new Set(orderRows.map((row) => row.order_id).filter(Boolean))
  let overlapOrderIds = 0
  const experimentIds = new Set()
  for (const row of experimentRows) {
    if (row.order_id && !experimentIds.has(row.order_id)) {
      experimentIds.add(row.order_id)
      if (orderIds.has(row.order_id)) overlapOrderIds += 1
    }
  }

  return {
    missing,
    missingExperiment,
    columnTypes: inferTypes(orderRows, columns),
    experimentColumnTypes: inferTypes(experimentRows, experimentColumns),
    duplicateOrderIds,
    invalidDates: invalidDates + experimentInvalidDates,
    orderInvalidDates: invalidDates,
    experimentInvalidDates,
    negativeMoneyValues,
    negativeRefundValues,
    negativeExperimentMoneyValues,
    invalidBooleanValues,
    testOrders,
    overlapOrderIds,
    orderCount: orderRows.length,
    experimentCount: experimentRows.length,
    experimentDuplicateOrderIds: experimentRows.length - experimentIds.size,
  }
}