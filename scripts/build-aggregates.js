import fs from 'node:fs'
import path from 'node:path'
import Papa from 'papaparse'

const DATA_DIRECTORY = path.resolve('public/data')
const DIMENSIONS = [
  'created_ist',
  'city',
  'source_system',
  'time_band',
  'hour',
  'promo_code',
  'refund_flag',
  'on_time',
  'discount_bucket',
  'delay_band',
  'experiment_group',
]
const SUM_FIELDS = [
  'gmv',
  'discount',
  'delivery_fee',
  'net_revenue',
  'basic_cm',
  'final_cm',
  'refund_gmv',
  'promised_minutes',
  'delivered_minutes',
  'rider_cost_per_order',
  'store_cost_per_order',
]
const COUNT_FIELDS = [
  'gmv',
  'discount',
  'delivery_fee',
  'net_revenue',
  'basic_cm',
  'final_cm',
  'refund_gmv',
  'promised_minutes',
  'delivered_minutes',
  'rider_cost_per_order',
  'store_cost_per_order',
]

function parseCsv(filename) {
  const filePath = path.join(DATA_DIRECTORY, filename)
  if (!fs.existsSync(filePath)) {
    throw new Error(`Required CSV is missing: ${filePath}`)
  }
  const result = Papa.parse(fs.readFileSync(filePath, 'utf8'), {
    header: true,
    dynamicTyping: true,
    skipEmptyLines: true,
  })
  if (result.errors.length) {
    throw new Error(`${filename} has ${result.errors.length} CSV parsing errors`)
  }
  return result.data
}

function toBoolean(value) {
  if (value === true || value === 1) return true
  if (value === false || value === 0) return false
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['true', '1', 'yes'].includes(normalized)) return true
    if (['false', '0', 'no'].includes(normalized)) return false
  }
  return null
}

function valueFor(row, field) {
  if (field === 'created_ist') {
    return String(row.created_ist || row.created_at || row.order_date || '').slice(0, 10)
  }
  if (field === 'refund_flag' || field === 'on_time') {
    const value = toBoolean(row[field])
    return value === null ? '' : String(value)
  }
  if (field === 'discount_bucket') return row.discount_bucket
  if (field === 'delay_band') return row.delay_band
  return row[field] === null || row[field] === undefined ? '' : String(row[field])
}

function addRow(group, row) {
  group.order_count += 1
  if (toBoolean(row.refund_flag) === true) group.refund_count += 1
  if (toBoolean(row.on_time) !== null) group.on_time_known_count += 1
  if (toBoolean(row.on_time) === true) group.on_time_count += 1
  if ((Number(row.final_cm) || 0) < 0) group.negative_cm_order_count += 1

  for (const field of SUM_FIELDS) {
    const value = Number(row[field])
    if (Number.isFinite(value)) {
      group[`${field}_sum`] += field === 'refund_gmv' ? Math.abs(value) : value
      group[`${field}_count`] += 1
    }
  }
}

function aggregate(rows, filename, experiment = false) {
  const sourceRows = rows.filter((row) => toBoolean(row.is_test) !== true)
  const positiveDiscounts = sourceRows
    .map((row) => Number(row.discount))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((left, right) => left - right)
  const discountThreshold = positiveDiscounts.length
    ? positiveDiscounts[Math.floor(positiveDiscounts.length * 0.65)]
    : 0

  const groups = new Map()
  for (const row of sourceRows) {
    const discount = Number(row.discount) || 0
    const promised = Number(row.promised_minutes)
    const delivered = Number(row.delivered_minutes)
    const delay = Number.isFinite(promised) && Number.isFinite(delivered) ? delivered - promised : null
    const enriched = {
      ...row,
      discount_bucket: discount <= 0 ? 'No discount' : discount <= discountThreshold ? 'Lower discount' : 'Higher discount',
      delay_band: delay === null ? 'Unavailable' : delay <= 0 ? 'On or before promise' : delay <= 5 ? '1–5 min late' : delay <= 10 ? '6–10 min late' : '11+ min late',
    }
    const keys = DIMENSIONS.map((field) => valueFor(enriched, field))
    if (!experiment) keys[DIMENSIONS.indexOf('experiment_group')] = ''
    const key = JSON.stringify(keys)
    let group = groups.get(key)
    if (!group) {
      group = {
        dimensions: keys,
        order_count: 0,
        refund_count: 0,
        on_time_count: 0,
        on_time_known_count: 0,
        negative_cm_order_count: 0,
      }
      for (const field of SUM_FIELDS) {
        group[`${field}_sum`] = 0
        group[`${field}_count`] = 0
      }
      groups.set(key, group)
    }
    addRow(group, enriched)
  }

  const output = {
    source_row_count: rows.length,
    business_order_count: sourceRows.length,
    dimensions: DIMENSIONS,
    sum_fields: SUM_FIELDS,
    count_fields: COUNT_FIELDS,
    rows: [...groups.values()].map((group) => [
      ...group.dimensions,
      group.order_count,
      ...SUM_FIELDS.map((field) => group[`${field}_sum`]),
      ...COUNT_FIELDS.map((field) => group[`${field}_count`]),
      group.refund_count,
      group.on_time_count,
      group.on_time_known_count,
      group.negative_cm_order_count,
    ]),
  }

  const outputPath = path.join(DATA_DIRECTORY, filename)
  fs.writeFileSync(outputPath, JSON.stringify(output))
  console.log(`${filename}: ${sourceRows.length} orders -> ${groups.size} groups, ${(fs.statSync(outputPath).size / 1024).toFixed(0)} KB JSON`)
}

aggregate(parseCsv('dashboard_orders.csv'), 'orders-aggregate.json')
aggregate(parseCsv('dashboard_experiment.csv'), 'experiment-aggregate.json', true)
