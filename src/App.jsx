import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import Papa from 'papaparse'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Database,
  Download,
  FlaskConical,
  LayoutDashboard,
  MapPin,
  Menu,
  Moon,
  RotateCcw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  Timer,
  TrendingUp,
  Truck,
  Upload,
  Wallet,
  X,
} from 'lucide-react'
import {
  averageField,
  booleanValue,
  countOrders,
  filterOrders,
  groupRows,
  hydrateAggregate,
  numberValue,
  orderDate,
  rateFor,
  sumField,
  sumRefundMagnitude,
  summarizeOrders,
  validateData,
} from './analytics'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import './App.css'

const NAVIGATION = [
  { id: 'overview', label: 'Executive Overview', icon: LayoutDashboard },
  { id: 'sales', label: 'Sales & Revenue', icon: TrendingUp },
  { id: 'delivery', label: 'Delivery Performance', icon: Truck },
  { id: 'refunds', label: 'Refund Analysis', icon: RotateCcw },
  { id: 'experiment', label: 'A/B Experiment', icon: FlaskConical },
  { id: 'cities', label: 'City Performance', icon: MapPin },
  { id: 'explorer', label: 'Raw Data Explorer', icon: Table2 },
]

const PAGE_COPY = {
  overview: ['Executive overview', 'A clear read on orders, revenue, and service quality.'],
  sales: ['Sales & revenue', 'Follow order value and revenue across the operating day.'],
  delivery: ['Delivery performance', 'Track promise attainment, delays, and delivery costs.'],
  refunds: ['Refund analysis', 'Understand where refunds are concentrated and how they affect revenue.'],
  experiment: ['A/B experiment', 'Compare control and free-delivery cohorts in the experiment dataset.'],
  cities: ['City performance', 'Compare demand, contribution, refunds, and delivery reliability by city.'],
  explorer: ['Raw data explorer', 'Search, sort, inspect, and export the filtered source records.'],
}

const INITIAL_FILTERS = {
  startDate: '',
  endDate: '',
  city: '',
  source: '',
  timeBand: '',
  hour: '',
  promo: '',
  refund: '',
  onTime: '',
  experimentGroup: '',
}

const COLORS = ['#2878ff', '#00a88f', '#f0a432', '#de6873', '#5969d6', '#66a7be', '#a28ac9', '#77a25c']
const CURRENCY = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const CURRENCY_PRECISE = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
const NUMBER = new Intl.NumberFormat('en-IN')
const PERCENT = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 })
const SELECTED_COLUMNS = ['order_id', 'created_ist', 'city', 'status', 'source_system', 'gmv', 'net_revenue', 'final_cm', 'refund_gmv', 'delivered_minutes', 'refund_flag', 'promo_code', 'is_test']

function formatCurrency(value, precise = false) {
  return (precise ? CURRENCY_PRECISE : CURRENCY).format(Number(value) || 0)
}

function formatCompactCurrency(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(Number(value) || 0)
}

function formatNumber(value) {
  return NUMBER.format(Number(value) || 0)
}

function tooltipCurrency(value) {
  return formatCurrency(value, true)
}

function titleCase(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function loadCsv(source, byteSize, onProgress) {
  return new Promise((resolve, reject) => {
    const rows = []
    let fields = []
    const errors = []
    const input = typeof source === 'string'
      ? fetch(source).then(async (response) => {
        if (!response.ok) throw new Error(`CSV request failed (${response.status}): ${source}`)
        if (!response.body) return response.blob()

        const reader = response.body.getReader()
        const chunks = []
        const contentLength = Number(response.headers.get('content-length')) || byteSize
        let received = 0
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(value)
          received += value.byteLength
          onProgress(contentLength ? Math.min(45, Math.round((received / contentLength) * 45)) : 5)
        }
        return new Blob(chunks, { type: response.headers.get('content-type') || 'text/csv' })
      })
      : Promise.resolve(source)

    input.then((blob) => {
      onProgress(50)
      Papa.parse(blob, {
        worker: false,
        header: true,
        dynamicTyping: true,
        skipEmptyLines: true,
        chunkSize: 1024 * 1024,
        chunk(result) {
          if (!fields.length) fields = result.meta.fields || []
          errors.push(...result.errors)
          rows.push(...result.data)
          const cursor = result.meta.cursor || 0
          const progress = byteSize ? Math.round((cursor / byteSize) * 48) : Math.round(rows.length / 30000)
          onProgress(Math.min(98, 50 + progress))
        },
        complete() {
          onProgress(100)
          resolve({ rows, fields, errors })
        },
        error(error) {
          reject(error)
        },
      })
    }).catch(reject)
  })
}

async function loadAggregate(source, onProgress) {
  const response = await fetch(source)
  if (!response.ok) throw new Error(`Aggregate request failed (${response.status}): ${source}`)
  onProgress(45)
  const payload = await response.json()
  onProgress(70)
  const rows = hydrateAggregate(payload)
  onProgress(100)
  return rows
}

function uniqueValues(rows, field, fallback = '') {
  return [...new Set(rows.map((row) => row[field]).filter((value) => value !== '' && value !== null && value !== undefined))]
    .sort((left, right) => String(left).localeCompare(String(right), undefined, { numeric: true }))
    .map(String)
    .concat(fallback ? ['(No promo)'] : [])
}

function collectOptions(rows) {
  return {
    cities: uniqueValues(rows, 'city'),
    sources: uniqueValues(rows, 'source_system'),
    timeBands: uniqueValues(rows, 'time_band'),
    hours: uniqueValues(rows, 'hour'),
    promos: uniqueValues(rows, 'promo_code', true),
  }
}

function citySummary(rows) {
  return groupRows(rows, (row) => row.city || 'Unknown', (group) => {
    const metrics = summarizeOrders(group)
    return {
      ...metrics,
      averageRiderCost: averageField(group, 'rider_cost_per_order'),
      averageDeliveryFee: averageField(group, 'delivery_fee'),
    }
  }).sort((left, right) => right.gmv - left.gmv)
}

function Insight({ icon: Icon, label, value, detail, tone = 'blue' }) {
  return (
    <div className={`insight-row tone-${tone}`}>
      <span className="insight-icon"><Icon size={16} /></span>
      <div className="insight-copy">
        <span className="insight-label">{label}</span>
        <strong>{value}</strong>
        {detail && <span className="insight-detail">{detail}</span>}
      </div>
    </div>
  )
}

function ChartPanel({ title, subtitle, children, className = '' }) {
  return (
    <section className={`panel chart-panel ${className}`}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button className="icon-button panel-more" aria-label={`${title} chart options`} title={title}>
          <ChevronDown size={16} />
        </button>
      </div>
      <div className="chart-content">{children}</div>
    </section>
  )
}

function KpiCard({ label, value, note, icon: Icon, tone, compact = false }) {
  return (
    <article className={`kpi-card ${compact ? 'compact' : ''}`}>
      <div className={`kpi-icon kpi-${tone}`}><Icon size={18} strokeWidth={2} /></div>
      <div className="kpi-content">
        <span className="kpi-label">{label}</span>
        <strong className="kpi-value">{value}</strong>
        {note && <span className="kpi-note">{note}</span>}
      </div>
    </article>
  )
}

function EmptyChart({ text = 'No records match the selected filters.' }) {
  return <div className="empty-chart">{text}</div>
}

function ChartTooltip({ active, payload, label, currency = false }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      {label && <strong>{label}</strong>}
      {payload.map((item) => (
        <div className="tooltip-line" key={item.dataKey}>
          <i style={{ background: item.color || item.fill }} />
          <span>{item.name || titleCase(item.dataKey)}</span>
          <b>{currency ? tooltipCurrency(item.value) : formatNumber(item.value)}</b>
        </div>
      ))}
    </div>
  )
}

function FilterBar({ filters, setFilters, options, onReset, experiment = false }) {
  const set = (key, value) => setFilters((current) => ({ ...current, [key]: value }))
  return (
    <div className="filter-bar">
      <div className="filter-title"><SlidersHorizontal size={15} /><span>Filters</span></div>
      <label className="filter-control date-control">
        <span>Date range</span>
        <span className="date-inputs"><input aria-label="Start date" type="date" value={filters.startDate} onChange={(event) => set('startDate', event.target.value)} /><span>to</span><input aria-label="End date" type="date" value={filters.endDate} onChange={(event) => set('endDate', event.target.value)} /></span>
      </label>
      <FilterSelect label="City" value={filters.city} onChange={(value) => set('city', value)} values={options.cities} />
      <FilterSelect label="Source" value={filters.source} onChange={(value) => set('source', value)} values={options.sources} />
      <FilterSelect label="Time band" value={filters.timeBand} onChange={(value) => set('timeBand', value)} values={options.timeBands} />
      <FilterSelect label="Hour" value={filters.hour} onChange={(value) => set('hour', value)} values={options.hours} />
      <FilterSelect label="Promo code" value={filters.promo} onChange={(value) => set('promo', value)} values={options.promos} />
      <FilterSelect label="Refund" value={filters.refund} onChange={(value) => set('refund', value)} values={['true', 'false']} displayValues={['Refunded', 'Not refunded']} />
      <FilterSelect label="On-time" value={filters.onTime} onChange={(value) => set('onTime', value)} values={['true', 'false']} displayValues={['On time', 'Late']} />
      {experiment && <FilterSelect label="Experiment group" value={filters.experimentGroup} onChange={(value) => set('experimentGroup', value)} values={['control', 'free_delivery']} displayValues={['Control', 'Free delivery']} />}
      <button className="reset-button" type="button" onClick={onReset}><RotateCcw size={14} /> Reset</button>
    </div>
  )
}

function FilterSelect({ label, value, onChange, values, displayValues = [] }) {
  return (
    <label className="filter-control">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All</option>
        {values.map((option, index) => <option key={option} value={option}>{displayValues[index] || option}</option>)}
      </select>
    </label>
  )
}

function MetricComparison({ metric, control, treatment, formatter }) {
  const difference = control ? ((treatment - control) / Math.abs(control)) * 100 : null
  const positive = difference !== null && difference >= 0
  return (
    <ChartPanel title={metric} subtitle="Per-order or rate comparison">
      <div className="comparison-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={[{ group: 'Control', value: control }, { group: 'Free delivery', value: treatment }]} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="group" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: 'var(--muted)' }} />
            <YAxis hide domain={[0, 'auto']} />
            <Tooltip formatter={(value) => formatter(value)} contentStyle={{ borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)' }} />
            <Bar dataKey="value" name={metric} radius={[4, 4, 0, 0]} maxBarSize={40}>
              <Cell fill="#2878ff" /><Cell fill="#00a88f" />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <span className={`comparison-delta ${difference === null ? '' : positive ? 'up' : 'down'}`}>
          {difference === null ? 'No control baseline' : `${positive ? '+' : ''}${difference.toFixed(1)}%`}
        </span>
      </div>
      <div className="comparison-values"><span>Control <b>{formatter(control)}</b></span><span>Free delivery <b>{formatter(treatment)}</b></span></div>
    </ChartPanel>
  )
}

function App() {
  const [activePage, setActivePage] = useState('overview')
  const [orderRows, setOrderRows] = useState([])
  const [experimentRows, setExperimentRows] = useState([])
  const [rawOrderRows, setRawOrderRows] = useState([])
  const [rawExperimentRows, setRawExperimentRows] = useState([])
  const [rawOrderLoaded, setRawOrderLoaded] = useState(false)
  const [rawExperimentLoaded, setRawExperimentLoaded] = useState(false)
  const [rawExplorerLoading, setRawExplorerLoading] = useState(false)
  const [rawExplorerError, setRawExplorerError] = useState('')
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [darkMode, setDarkMode] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState('')
  const [loadError, setLoadError] = useState('')
  const [progress, setProgress] = useState({ orders: 0, experiment: 0 })
  const [parseWarnings, setParseWarnings] = useState({ orders: 0, experiment: 0 })
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search.trim().toLowerCase())
  const [sortColumn, setSortColumn] = useState('created_ist')
  const [sortDirection, setSortDirection] = useState('desc')
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const started = useRef(false)
  const rawLoadStarted = useRef(false)
  const orderUploadRef = useRef(null)
  const experimentUploadRef = useRef(null)

  useEffect(() => {
    if (started.current) return
    started.current = true
    Promise.all([
      loadAggregate(new URL(`${import.meta.env.BASE_URL}data/orders-aggregate.json`, window.location.href).href, (value) => setProgress((current) => ({ ...current, orders: value }))),
      loadAggregate(new URL(`${import.meta.env.BASE_URL}data/experiment-aggregate.json`, window.location.href).href, (value) => setProgress((current) => ({ ...current, experiment: value }))),
    ]).then(([orders, experiment]) => {
      setOrderRows(orders)
      setExperimentRows(experiment)
      setLoading(false)
    }).catch((error) => {
      setLoadError(error.message || 'The CSV files could not be loaded.')
      setLoading(false)
    })
  }, [])

  useEffect(() => {
    if (activePage !== 'explorer' || rawLoadStarted.current || (rawOrderLoaded && rawExperimentLoaded)) return
    rawLoadStarted.current = true
    setRawExplorerLoading(true)
    setRawExplorerError('')
    Promise.all([
      rawOrderLoaded ? Promise.resolve({ rows: rawOrderRows, errors: [] }) : loadCsv(new URL(`${import.meta.env.BASE_URL}data/dashboard_orders.csv`, window.location.href).href, 34286695, (value) => setProgress((current) => ({ ...current, orders: value }))),
      rawExperimentLoaded ? Promise.resolve({ rows: rawExperimentRows, errors: [] }) : loadCsv(new URL(`${import.meta.env.BASE_URL}data/dashboard_experiment.csv`, window.location.href).href, 7215492, (value) => setProgress((current) => ({ ...current, experiment: value }))),
    ]).then(([orders, experiment]) => {
      setRawOrderRows(orders.rows)
      setRawExperimentRows(experiment.rows)
      setRawOrderLoaded(true)
      setRawExperimentLoaded(true)
      setParseWarnings({ orders: orders.errors.length, experiment: experiment.errors.length })
    }).catch((error) => {
      setRawExplorerError(error.message || 'Could not load raw CSV files.')
      rawLoadStarted.current = false
    }).finally(() => setRawExplorerLoading(false))
  }, [activePage, rawOrderLoaded, rawExperimentLoaded, rawOrderRows, rawExperimentRows])

  const options = useMemo(() => collectOptions(orderRows), [orderRows])
  const filteredOrders = useMemo(() => filterOrders(orderRows, filters), [orderRows, filters])
  const explorerOrders = useMemo(() => activePage === 'explorer' && rawOrderLoaded ? filterOrders(rawOrderRows, filters, true) : [], [activePage, rawOrderLoaded, rawOrderRows, filters])
  const filteredExperiment = useMemo(() => activePage === 'experiment' ? filterOrders(experimentRows, filters).filter((row) => !filters.experimentGroup || row.experiment_group === filters.experimentGroup) : [], [activePage, experimentRows, filters])
  const kpis = useMemo(() => summarizeOrders(filteredOrders), [filteredOrders])
  const dataQuality = useMemo(() => rawOrderLoaded && rawExperimentLoaded ? validateData(rawOrderRows, rawExperimentRows) : null, [rawOrderLoaded, rawExperimentLoaded, rawOrderRows, rawExperimentRows])
  const pageCopy = PAGE_COPY[activePage]

  async function handleUpload(event, type) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploading(type)
    setLoadError('')
    setProgress((current) => ({ ...current, [type]: 0 }))
    try {
      const result = await loadCsv(file, file.size, (value) => setProgress((current) => ({ ...current, [type]: value })))
      if (type === 'orders') {
        setOrderRows(result.rows)
        setRawOrderRows(result.rows)
        setRawOrderLoaded(true)
        setParseWarnings((current) => ({ ...current, orders: result.errors.length }))
      } else {
        setExperimentRows(result.rows)
        setRawExperimentRows(result.rows)
        setRawExperimentLoaded(true)
        setParseWarnings((current) => ({ ...current, experiment: result.errors.length }))
      }
    } catch (error) {
      setLoadError(error.message || `Could not read the ${type} CSV.`)
    } finally {
      setUploading('')
    }
  }

  function resetFilters() {
    setFilters(INITIAL_FILTERS)
    setPageNumber(1)
  }

  function updateFilters(update) {
    setFilters(update)
    setPageNumber(1)
  }

  function exportRows(rows, filename) {
    if (!rows.length) return
    const csv = Papa.unparse(rows)
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const dailyTrend = useMemo(() => ['overview', 'sales'].includes(activePage) ? groupRows(filteredOrders, orderDate, (group) => ({ gmv: sumField(group, 'gmv'), orders: countOrders(group) })).filter((row) => row.key).sort((left, right) => left.key.localeCompare(right.key)) : [], [activePage, filteredOrders])
  const cityData = useMemo(() => ['overview', 'sales', 'delivery', 'cities'].includes(activePage) ? citySummary(filteredOrders) : [], [activePage, filteredOrders])
  const hourlyData = useMemo(() => ['overview', 'delivery'].includes(activePage) ? groupRows(filteredOrders, (row) => Number(row.hour), (group) => ({ orders: countOrders(group), onTimeRate: rateFor(group, 'on_time'), avgDelivery: averageField(group, 'delivered_minutes') })).sort((left, right) => Number(left.key) - Number(right.key)) : [], [activePage, filteredOrders])
  const timeBandData = useMemo(() => activePage === 'sales' ? groupRows(filteredOrders, (row) => row.time_band || 'Unknown', (group) => ({ orders: countOrders(group), gmv: sumField(group, 'gmv'), netRevenue: sumField(group, 'net_revenue'), cm: sumField(group, 'final_cm'), onTimeRate: rateFor(group, 'on_time'), refundRate: summarizeOrders(group).refundRate })) : [], [activePage, filteredOrders])
  const sourceData = useMemo(() => ['overview', 'sales'].includes(activePage) ? groupRows(filteredOrders, (row) => row.source_system || 'Unknown', (group) => ({ orders: countOrders(group), gmv: sumField(group, 'gmv') })).sort((left, right) => right.orders - left.orders) : [], [activePage, filteredOrders])
  const discountData = useMemo(() => {
    if (activePage !== 'sales') return []
    const aggregated = filteredOrders.some((row) => row.__aggregate)
    const discountValues = aggregated ? [] : filteredOrders.map((row) => numberValue(row.discount) ?? 0)
    const positiveDiscounts = discountValues.filter((value) => value > 0).sort((left, right) => left - right)
    const threshold = positiveDiscounts.length ? positiveDiscounts[Math.floor(positiveDiscounts.length * 0.65)] : 0
    return groupRows(filteredOrders, (row) => {
      if (row.__aggregate) return row.discount_bucket || 'No discount'
      const discount = numberValue(row.discount) ?? 0
      return discount <= 0 ? 'No discount' : discount <= threshold ? 'Lower discount' : 'Higher discount'
    }, (group) => ({ orders: countOrders(group), avgDiscount: averageField(group, 'discount'), avgGmv: averageField(group, 'gmv'), avgNetRevenue: averageField(group, 'net_revenue'), avgFinalCm: averageField(group, 'final_cm') }))
  }, [activePage, filteredOrders])
  const deliveryOutcome = useMemo(() => {
    if (activePage !== 'delivery') return []
    const aggregateRows = filteredOrders.filter((row) => row.__aggregate)
    if (aggregateRows.length) {
      const onTime = aggregateRows.reduce((count, row) => count + row.on_time_count, 0)
      const known = aggregateRows.reduce((count, row) => count + row.on_time_known_count, 0)
      return [{ key: 'On time', count: onTime }, { key: 'Late', count: known - onTime }]
    }
    const knownRows = filteredOrders.filter((row) => booleanValue(row.on_time) !== null)
    return [
      { key: 'On time', count: knownRows.filter((row) => booleanValue(row.on_time)).length },
      { key: 'Late', count: knownRows.filter((row) => !booleanValue(row.on_time)).length },
    ]
  }, [activePage, filteredOrders])
  const delayData = useMemo(() => activePage === 'delivery' ? groupRows(filteredOrders, (row) => {
    if (row.__aggregate) return row.delay_band || 'Unavailable'
    const delivered = numberValue(row.delivered_minutes)
    const promised = numberValue(row.promised_minutes)
    if (delivered === null || promised === null) return 'Unavailable'
    const delay = delivered - promised
    if (delay <= 0) return 'On or before promise'
    if (delay <= 5) return '1–5 min late'
    if (delay <= 10) return '6–10 min late'
    return '11+ min late'
  }, (group) => ({ orders: countOrders(group) })).sort((left, right) => right.orders - left.orders) : [], [activePage, filteredOrders])
  const refundDaily = useMemo(() => activePage === 'refunds' ? groupRows(filteredOrders.filter((row) => booleanValue(row.refund_flag) === true), orderDate, (group) => ({ refundGmv: sumRefundMagnitude(group), refunds: countOrders(group) })).filter((row) => row.key).sort((left, right) => left.key.localeCompare(right.key)) : [], [activePage, filteredOrders])
  const promoData = useMemo(() => activePage === 'refunds' ? groupRows(filteredOrders, (row) => row.promo_code || '(No promo)', (group) => ({ orders: countOrders(group), refunds: summarizeOrders(group).refundCount, refundRate: summarizeOrders(group).refundRate, netRevenue: sumField(group, 'net_revenue'), refundedGmv: sumRefundMagnitude(group) })).sort((left, right) => right.orders - left.orders).slice(0, 12) : [], [activePage, filteredOrders])
  const cityRefundData = useMemo(() => activePage === 'refunds' ? groupRows(filteredOrders, (row) => row.city || 'Unknown', (group) => ({ orders: countOrders(group), refunds: summarizeOrders(group).refundCount, refundRate: summarizeOrders(group).refundRate, refundGmv: sumRefundMagnitude(group) })).sort((left, right) => right.refundRate - left.refundRate) : [], [activePage, filteredOrders])
  const experimentSummary = useMemo(() => {
    if (activePage !== 'experiment') return {}
    const groups = groupRows(filteredExperiment, (row) => row.experiment_group || 'Unassigned', (group) => ({
      orders: countOrders(group),
      averageGmv: averageField(group, 'gmv'),
      averageNetRevenue: averageField(group, 'net_revenue'),
      averageFinalCm: averageField(group, 'final_cm'),
      averageDeliveryFee: averageField(group, 'delivery_fee'),
      refundRate: summarizeOrders(group).refundRate,
      onTimeRate: rateFor(group, 'on_time'),
      averageStoreCost: averageField(group, 'store_cost_per_order'),
      totalCm: sumField(group, 'final_cm'),
    }))
    return Object.fromEntries(groups.map((group) => [group.key, group]))
  }, [activePage, filteredExperiment])
  const insights = useMemo(() => {
    if (activePage !== 'overview') return []
    if (!cityData.length || !filteredOrders.length) return []
    const mostProfitable = [...cityData].sort((left, right) => right.finalCm - left.finalCm)[0]
    const highestRefund = [...cityData].sort((left, right) => right.refundRate - left.refundRate)[0]
    const bestDelivery = [...cityData].filter((city) => city.orders >= 20).sort((left, right) => right.onTimeRate - left.onTimeRate)[0] || [...cityData].sort((left, right) => right.onTimeRate - left.onTimeRate)[0]
    const peakHour = [...hourlyData].sort((left, right) => right.orders - left.orders)[0]
    const topGmv = cityData[0]
    const riskCities = cityData.filter((city) => city.finalCm < 0).sort((left, right) => left.finalCm - right.finalCm)
    const negativeCmOrders = filteredOrders.reduce((count, row) => count + (row.__aggregate ? row.negative_cm_order_count : numberValue(row.final_cm) < 0 ? 1 : 0), 0)
    return [
      { icon: TrendingUp, label: 'Highest GMV city', value: topGmv.key, detail: formatCurrency(topGmv.gmv), tone: 'blue' },
      { icon: Wallet, label: 'Most profitable city', value: mostProfitable.key, detail: `${formatCurrency(mostProfitable.finalCm)} final contribution`, tone: 'teal' },
      { icon: AlertTriangle, label: 'Highest refund rate', value: highestRefund.key, detail: PERCENT.format(highestRefund.refundRate), tone: 'amber' },
      { icon: Truck, label: 'Best delivery performance', value: bestDelivery.key, detail: `${PERCENT.format(bestDelivery.onTimeRate)} on time`, tone: 'teal' },
      { icon: Clock3, label: 'Peak ordering hour', value: `${String(peakHour?.key ?? '').padStart(2, '0')}:00`, detail: `${formatNumber(peakHour?.orders)} orders`, tone: 'blue' },
      { icon: AlertTriangle, label: 'Order-level CM risk', value: `${formatNumber(negativeCmOrders)} negative-CM orders`, detail: `${PERCENT.format(negativeCmOrders / countOrders(filteredOrders))} of selected orders`, tone: negativeCmOrders ? 'amber' : 'teal' },
      { icon: AlertTriangle, label: 'Contribution watch', value: riskCities.length ? `${riskCities.length} city${riskCities.length === 1 ? '' : 'ies'} below zero` : 'No negative city total', detail: riskCities.slice(0, 2).map((city) => city.key).join(', ') || 'Current selection', tone: riskCities.length ? 'amber' : 'teal' },
    ]
  }, [activePage, cityData, filteredOrders, hourlyData])

  const searchedRows = useMemo(() => {
    if (!deferredSearch) return explorerOrders
    return explorerOrders.filter((row) => SELECTED_COLUMNS.some((column) => String(row[column] ?? '').toLowerCase().includes(deferredSearch)))
  }, [deferredSearch, explorerOrders])
  const sortedRows = useMemo(() => {
    const sorted = [...searchedRows].sort((left, right) => {
      const first = left[sortColumn]
      const second = right[sortColumn]
      if (typeof first === 'number' && typeof second === 'number') return first - second
      const firstText = String(first ?? '')
      const secondText = String(second ?? '')
      return firstText < secondText ? -1 : firstText > secondText ? 1 : 0
    })
    return sortDirection === 'desc' ? sorted.reverse() : sorted
  }, [searchedRows, sortColumn, sortDirection])
  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize))
  const visibleRows = sortedRows.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)

  function changeSort(column) {
    if (sortColumn === column) setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc')
    else {
      setSortColumn(column)
      setSortDirection('asc')
    }
  }

  if (loading) {
    return (
      <main className="loading-screen">
        <div className="loading-mark"><Activity size={25} /></div>
        <span className="eyebrow">QUICK COMMERCE / BUSINESS INTELLIGENCE</span>
        <h1>Preparing your dashboard</h1>
        <p>Reading both supplied CSV files in a background worker.</p>
        <div className="load-progress-list">
          <ProgressLine label="Orders dataset" value={progress.orders} />
          <ProgressLine label="Experiment dataset" value={progress.experiment} />
        </div>
        {loadError && <p className="load-error">{loadError} Upload valid CSV files from the dashboard to continue.</p>}
        {loadError && <div className="load-upload-actions"><label className="upload-button"><Upload size={15} /> Orders CSV<input type="file" accept=".csv,text/csv" onChange={(event) => handleUpload(event, 'orders')} /></label><label className="upload-button"><Upload size={15} /> Experiment CSV<input type="file" accept=".csv,text/csv" onChange={(event) => handleUpload(event, 'experiment')} /></label></div>}
      </main>
    )
  }

  return (
    <div className={`app-shell ${darkMode ? 'dark' : ''}`}>
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><span className="brand-mark"><Activity size={18} /></span><span><b>swift</b><small>COMMERCE INTELLIGENCE</small></span><button className="mobile-close icon-button" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={18} /></button></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Dashboard sections">
          {NAVIGATION.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${activePage === id ? 'active' : ''}`} onClick={() => { setActivePage(id); setSidebarOpen(false) }}><Icon size={17} /><span>{label}</span>{activePage === id && <span className="nav-active-dot" />}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="data-status"><span className="status-dot" /><span>Data connected</span><small>{formatNumber(countOrders(orderRows))} order rows</small></div>
          <div className="sidebar-footer"><span>Quick Commerce</span><span>v1.0</span></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" onClick={() => setSidebarOpen(true)} aria-label="Open navigation"><Menu size={19} /></button>
          <div className="breadcrumb"><span>Analytics</span><span className="breadcrumb-slash">/</span><b>{pageCopy[0]}</b></div>
          <div className="topbar-actions"><span className="data-date"><CalendarDays size={15} /> {orderRows.length ? `${formatNumber(kpis.orders)} orders in view` : 'No data loaded'}</span><button className="theme-toggle icon-button" onClick={() => setDarkMode((value) => !value)} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>{darkMode ? <Sun size={17} /> : <Moon size={17} />}</button><button className="avatar-button" title="Analyst profile">NA</button></div>
        </header>

        <div className="page-content">
          <div className="page-heading"><div><span className="eyebrow">QUICK COMMERCE / BUSINESS INTELLIGENCE</span><h1>{pageCopy[0]}</h1><p>{pageCopy[1]}</p></div><div className="heading-actions"><label className="upload-button"><Upload size={15} /> Upload orders<input ref={orderUploadRef} type="file" accept=".csv,text/csv" onChange={(event) => handleUpload(event, 'orders')} /></label><label className="upload-button secondary"><Upload size={15} /> Upload experiment<input ref={experimentUploadRef} type="file" accept=".csv,text/csv" onChange={(event) => handleUpload(event, 'experiment')} /></label></div></div>
          {uploading && <div className="upload-progress"><span className="spinner small" /> Updating {uploading} dataset, {progress[uploading]}% complete</div>}
          {loadError && <div className="notice error-notice"><AlertTriangle size={16} />{loadError}<button onClick={() => setLoadError('')} aria-label="Dismiss"><X size={15} /></button></div>}
          {(parseWarnings.orders || parseWarnings.experiment) > 0 && <div className="notice warning-notice"><AlertTriangle size={16} />CSV parser reported {parseWarnings.orders + parseWarnings.experiment} malformed rows. Parsed rows remain available; review the source file.</div>}
          <FilterBar filters={filters} setFilters={updateFilters} options={options} onReset={resetFilters} experiment={activePage === 'experiment'} />

          {activePage === 'overview' && <OverviewPage kpis={kpis} filteredOrders={filteredOrders} dailyTrend={dailyTrend} cityData={cityData} hourlyData={hourlyData} sourceData={sourceData} insights={insights} setActivePage={setActivePage} />}
          {activePage === 'sales' && <SalesPage dailyTrend={dailyTrend} cityData={cityData} timeBandData={timeBandData} sourceData={sourceData} discountData={discountData} />}
          {activePage === 'delivery' && <DeliveryPage filteredOrders={filteredOrders} deliveryOutcome={deliveryOutcome} cityData={cityData} hourlyData={hourlyData} delayData={delayData} />}
          {activePage === 'refunds' && <RefundPage kpis={kpis} cityRefundData={cityRefundData} refundDaily={refundDaily} promoData={promoData} />}
          {activePage === 'experiment' && <ExperimentPage rows={filteredExperiment} summary={experimentSummary} />}
          {activePage === 'cities' && <CityPage cityData={cityData} />}
          {activePage === 'explorer' && <ExplorerPage rows={visibleRows} total={sortedRows.length} search={search} setSearch={setSearch} sortColumn={sortColumn} sortDirection={sortDirection} changeSort={changeSort} pageNumber={pageNumber} setPageNumber={setPageNumber} pageCount={pageCount} pageSize={pageSize} setPageSize={setPageSize} exportRows={() => exportRows(searchedRows, 'quick-commerce-filtered-orders.csv')} quality={dataQuality} warnings={parseWarnings} loading={rawExplorerLoading} loadError={rawExplorerError} />}
          <footer className="page-footer"><span>Source: supplied order and experiment CSVs</span><span>Test orders excluded from business metrics</span></footer>
        </div>
      </main>
      {sidebarOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
    </div>
  )
}

function ProgressLine({ label, value }) {
  return <div className="progress-line"><div><span>{label}</span><b>{value}%</b></div><span className="progress-track"><i style={{ width: `${value}%` }} /></span></div>
}

function OverviewPage({ kpis, filteredOrders, dailyTrend, cityData, hourlyData, sourceData, insights, setActivePage }) {
  const totalOrderCount = countOrders(filteredOrders)
  return (
    <>
      <section className="kpi-grid">
        <KpiCard label="Total orders" value={formatNumber(kpis.orders)} note="Test orders excluded" icon={ShoppingBag} tone="blue" />
        <KpiCard label="Total GMV" value={formatCompactCurrency(kpis.gmv)} note={formatCurrency(kpis.gmv, true)} icon={CircleDollarSign} tone="teal" />
        <KpiCard label="Net revenue" value={formatCompactCurrency(kpis.netRevenue)} note="After discounts and fees" icon={Wallet} tone="indigo" />
        <KpiCard label="Final contribution" value={formatCompactCurrency(kpis.finalCm)} note={`${PERCENT.format(kpis.cmPercent)} of GMV`} icon={TrendingUp} tone="amber" />
        <KpiCard label="Average order value" value={formatCurrency(kpis.averageOrderValue)} note="GMV per order" icon={BarChart3} tone="blue" />
        <KpiCard label="On-time delivery" value={PERCENT.format(kpis.onTimeRate)} note="Known delivery statuses" icon={Truck} tone="teal" />
        <KpiCard label="Refund rate" value={PERCENT.format(kpis.refundRate)} note={`${formatNumber(kpis.refundCount)} flagged orders`} icon={RotateCcw} tone="rose" />
        <KpiCard label="Average delivery" value={`${kpis.averageDeliveryMinutes.toFixed(1)} min`} note={`${kpis.averagePromisedMinutes.toFixed(1)} min promised`} icon={Timer} tone="indigo" />
        <KpiCard label="Refunded GMV" value={formatCompactCurrency(kpis.refundedGmv)} note="Signed source amounts shown as magnitude" icon={CircleDollarSign} tone="amber" />
      </section>
      <div className="overview-grid">
        <ChartPanel title="Daily GMV trend" subtitle="Revenue movement across the selected period" className="span-2">
          {dailyTrend.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={dailyTrend} margin={{ top: 10, right: 14, left: 0, bottom: 0 }}><defs><linearGradient id="gmvFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2878ff" stopOpacity={0.22} /><stop offset="100%" stopColor="#2878ff" stopOpacity={0.01} /></linearGradient></defs><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickFormatter={(value) => value.slice(5)} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} minTickGap={25} /><YAxis tickFormatter={formatCompactCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} width={68} /><Tooltip content={<ChartTooltip currency />} /><Area type="monotone" dataKey="gmv" name="GMV" stroke="#2878ff" strokeWidth={2.2} fill="url(#gmvFill)" activeDot={{ r: 4 }} /></AreaChart></ResponsiveContainer> : <EmptyChart />}
        </ChartPanel>
        <section className="panel insights-panel"><div className="panel-heading"><div><h2>Business signals</h2><p>Highlights from the current selection</p></div><Sparkles size={17} className="panel-heading-icon" /></div><div className="insights-list">{insights.map((item) => <Insight key={item.label} {...item} />)}</div></section>
        <ChartPanel title="City GMV" subtitle="Where demand is concentrated">
          {cityData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={cityData} layout="vertical" margin={{ top: 4, right: 14, left: 10, bottom: 0 }}><CartesianGrid horizontal={false} stroke="var(--grid)" /><XAxis type="number" tickFormatter={formatCompactCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis type="category" dataKey="key" width={72} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} /><Tooltip content={<ChartTooltip currency />} /><Bar dataKey="gmv" name="GMV" fill="#2878ff" radius={[0, 4, 4, 0]} maxBarSize={20} /></BarChart></ResponsiveContainer> : <EmptyChart />}
        </ChartPanel>
        <ChartPanel title="Hourly order distribution" subtitle="Demand by local order hour">
          {hourlyData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={hourlyData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickFormatter={(value) => `${String(value).padStart(2, '0')}`} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} interval={2} /><YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip labelFormatter={(value) => `${String(value).padStart(2, '0')}:00`} content={<ChartTooltip />} /><Bar dataKey="orders" name="Orders" fill="#00a88f" radius={[4, 4, 0, 0]} maxBarSize={22} /></BarChart></ResponsiveContainer> : <EmptyChart />}
        </ChartPanel>
        <section className="panel source-panel">
          <div className="panel-heading"><div><h2>Order sources</h2><p>Share of filtered orders</p></div><button className="text-action" onClick={() => setActivePage('sales')}>Details <ArrowUpRight size={14} /></button></div>
          <div className="source-visual">
            {sourceData.length ? <>
              <div className="source-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={sourceData} dataKey="orders" nameKey="key" innerRadius="66%" outerRadius="92%" paddingAngle={3} stroke="none">{sourceData.map((item, index) => <Cell key={item.key} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value) => formatNumber(value)} /></PieChart></ResponsiveContainer><div className="donut-total"><b>{formatNumber(totalOrderCount)}</b><span>orders</span></div></div>
              <div className="source-legend">{sourceData.map((item, index) => <div key={item.key}><i style={{ background: COLORS[index % COLORS.length] }} /><span>{item.key}</span><b>{PERCENT.format(item.orders / Math.max(totalOrderCount, 1))}</b></div>)}</div>
            </> : <EmptyChart />}
          </div>
        </section>
      </div>
    </>
  )
}

function SalesPage({ dailyTrend, cityData, timeBandData, sourceData, discountData }) {
  const revenueCity = [...cityData].sort((left, right) => right.netRevenue - left.netRevenue)
  const cmCity = [...cityData].sort((left, right) => right.finalCm - left.finalCm)
  return (
    <div className="chart-grid">
      <ChartPanel title="Daily GMV trend" subtitle="Gross merchandise value by order date" className="span-2"><ResponsiveContainer width="100%" height="100%"><LineChart data={dailyTrend} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickFormatter={(value) => value.slice(5)} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} minTickGap={22} /><YAxis tickFormatter={formatCompactCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} width={66} /><Tooltip content={<ChartTooltip currency />} /><Line type="monotone" dataKey="gmv" name="GMV" stroke="#2878ff" strokeWidth={2.4} dot={false} activeDot={{ r: 4 }} /></LineChart></ResponsiveContainer></ChartPanel>
      <CityBar title="City-wise GMV" data={cityData} field="gmv" currency />
      <CityBar title="City-wise net revenue" data={revenueCity} field="netRevenue" currency />
      <CityBar title="City-wise contribution margin" data={cmCity} field="finalCm" currency />
      <ChartPanel title="Weekly order trend" subtitle="Weekly volume, starting Monday" className="span-2"><WeeklyOrders data={dailyTrend} /></ChartPanel>
      <ChartPanel title="Time band performance" subtitle="Revenue and contribution by time band"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={timeBandData} margin={{ top: 8, right: 14, left: 2, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} /><YAxis yAxisId="money" tickFormatter={formatCompactCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} width={65} /><YAxis yAxisId="rate" orientation="right" tickFormatter={(value) => `${Math.round(value * 100)}%`} domain={[0, 1]} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip content={<ChartTooltip currency />} /><Legend /><Bar yAxisId="money" dataKey="netRevenue" name="Net revenue" fill="#2878ff" radius={[4, 4, 0, 0]} /><Line yAxisId="money" dataKey="cm" name="Contribution" stroke="#00a88f" strokeWidth={2} /><Line yAxisId="rate" dataKey="onTimeRate" name="On time rate" stroke="#e7a233" strokeWidth={2} /></ComposedChart></ResponsiveContainer></ChartPanel>
      <ChartPanel title="Source system distribution" subtitle="Orders by acquisition source"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={sourceData} dataKey="orders" nameKey="key" innerRadius="48%" outerRadius="76%" paddingAngle={3} stroke="none" label={({ key, percent }) => `${key} ${(percent * 100).toFixed(0)}%`}>{sourceData.map((item, index) => <Cell key={item.key} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value) => formatNumber(value)} /></PieChart></ResponsiveContainer></ChartPanel>
      <ChartPanel title="Discount impact on revenue" subtitle="Order cohorts by discount level" className="span-2"><ResponsiveContainer width="100%" height="100%"><BarChart data={discountData} margin={{ top: 10, right: 14, left: 4, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} /><YAxis tickFormatter={formatCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} width={72} /><Tooltip formatter={(value) => formatCurrency(value, true)} /><Legend /><Bar dataKey="avgNetRevenue" name="Avg net revenue / order" fill="#2878ff" radius={[4, 4, 0, 0]} /><Bar dataKey="avgFinalCm" name="Avg final CM / order" fill="#00a88f" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></ChartPanel>
    </div>
  )
}

function WeeklyOrders({ data }) {
  const weeks = new Map()
  for (const day of data) {
    const date = new Date(`${day.key}T12:00:00`)
    const dayOfWeek = (date.getDay() + 6) % 7
    date.setDate(date.getDate() - dayOfWeek)
    const key = date.toISOString().slice(0, 10)
    const current = weeks.get(key) || { key, orders: 0, gmv: 0 }
    current.orders += day.orders
    current.gmv += day.gmv
    weeks.set(key, current)
  }
  return <ResponsiveContainer width="100%" height="100%"><BarChart data={[...weeks.values()]} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickFormatter={(value) => value.slice(5)} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} minTickGap={20} /><YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip labelFormatter={(value) => `Week of ${value}`} content={<ChartTooltip />} /><Bar dataKey="orders" name="Orders" fill="#00a88f" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
}

function CityBar({ title, data, field, currency = false }) {
  return <ChartPanel title={title} subtitle="Ranked across selected cities"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} layout="vertical" margin={{ top: 6, right: 15, left: 10, bottom: 0 }}><CartesianGrid horizontal={false} stroke="var(--grid)" /><XAxis type="number" tickFormatter={currency ? formatCompactCurrency : formatNumber} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis type="category" dataKey="key" width={72} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} /><Tooltip content={<ChartTooltip currency={currency} />} /><Bar dataKey={field} name={title.replace('City-wise ', '')} fill={field === 'finalCm' ? '#00a88f' : '#2878ff'} radius={[0, 4, 4, 0]} maxBarSize={21} /></BarChart></ResponsiveContainer></ChartPanel>
}

function DeliveryPage({ filteredOrders, deliveryOutcome, cityData, hourlyData, delayData }) {
  const deliveryCities = [...cityData].sort((left, right) => right.onTimeRate - left.onTimeRate)
  const riderCosts = [...cityData].sort((left, right) => right.averageRiderCost - left.averageRiderCost)
  const metrics = summarizeOrders(filteredOrders)
  const onTimeKnown = filteredOrders.reduce((count, row) => count + (row.__aggregate ? row.on_time_known_count : booleanValue(row.on_time) !== null ? 1 : 0), 0)
  return (
    <>
      <section className="kpi-grid compact-grid"><KpiCard compact label="On-time delivery rate" value={PERCENT.format(metrics.onTimeRate)} note={`${formatNumber(onTimeKnown)} known statuses`} icon={Truck} tone="teal" /><KpiCard compact label="Avg promised time" value={`${metrics.averagePromisedMinutes.toFixed(1)} min`} note="Valid promise values" icon={Clock3} tone="blue" /><KpiCard compact label="Avg delivered time" value={`${metrics.averageDeliveryMinutes.toFixed(1)} min`} note="Valid delivery values" icon={Timer} tone="indigo" /><KpiCard compact label="Avg rider cost / order" value={formatCurrency(averageField(filteredOrders, 'rider_cost_per_order'), true)} note="Across selected orders" icon={Wallet} tone="amber" /></section>
      <div className="chart-grid">
        <ChartPanel title="On-time vs late deliveries" subtitle="Known on-time flags only"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={deliveryOutcome} dataKey="count" nameKey="key" innerRadius="54%" outerRadius="77%" paddingAngle={4} stroke="none" label={({ key, percent }) => `${key} ${(percent * 100).toFixed(1)}%`}>{deliveryOutcome.map((item, index) => <Cell key={item.key} fill={index ? '#e37a7d' : '#00a88f'} />)}</Pie><Tooltip formatter={(value) => formatNumber(value)} /></PieChart></ResponsiveContainer><div className="chart-footnote">Denominator: {formatNumber(onTimeKnown)} records with a known status</div></ChartPanel>
        <ChartPanel title="Delivery delay analysis" subtitle="Actual delivered minutes minus promised minutes"><ResponsiveContainer width="100%" height="100%"><BarChart data={delayData} margin={{ top: 6, right: 10, left: -10, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 9 }} interval={0} angle={-12} textAnchor="end" height={44} /><YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip content={<ChartTooltip />} /><Bar dataKey="orders" name="Orders" fill="#e7a233" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></ChartPanel>
        <CityBar title="City-wise on-time delivery rate" data={deliveryCities} field="onTimeRate" />
        <ChartPanel title="Rider cost by city" subtitle="Average rider cost per order"><ResponsiveContainer width="100%" height="100%"><BarChart data={riderCosts} layout="vertical" margin={{ top: 6, right: 12, left: 10, bottom: 0 }}><CartesianGrid horizontal={false} stroke="var(--grid)" /><XAxis type="number" tickFormatter={formatCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis type="category" dataKey="key" width={70} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} /><Tooltip formatter={(value) => formatCurrency(value, true)} /><Bar dataKey="averageRiderCost" name="Rider cost / order" fill="#5969d6" radius={[0, 4, 4, 0]} maxBarSize={22} /></BarChart></ResponsiveContainer></ChartPanel>
        <ChartPanel title="Hourly delivery performance" subtitle="On-time rate and mean delivery duration" className="span-2"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={hourlyData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickFormatter={(value) => String(value).padStart(2, '0')} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} interval={2} /><YAxis yAxisId="minutes" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis yAxisId="rate" orientation="right" domain={[0, 1]} tickFormatter={(value) => `${Math.round(value * 100)}%`} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip /><Legend /><Bar yAxisId="minutes" dataKey="avgDelivery" name="Avg delivered minutes" fill="#2878ff" radius={[4, 4, 0, 0]} /><Line yAxisId="rate" dataKey="onTimeRate" name="On-time rate" stroke="#00a88f" strokeWidth={2.4} dot={false} /></ComposedChart></ResponsiveContainer></ChartPanel>
      </div>
    </>
  )
}

function RefundPage({ kpis, cityRefundData, refundDaily, promoData }) {
  return (
    <>
      <section className="kpi-grid compact-grid"><KpiCard compact label="Total refunded GMV" value={formatCompactCurrency(kpis.refundedGmv)} note={formatCurrency(kpis.refundedGmv, true)} icon={CircleDollarSign} tone="amber" /><KpiCard compact label="Refund rate" value={PERCENT.format(kpis.refundRate)} note={`${formatNumber(kpis.refundCount)} flagged orders`} icon={RotateCcw} tone="rose" /><KpiCard compact label="Revenue after refunds" value={formatCurrency(kpis.netRevenue - kpis.refundedGmv)} note="Net revenue less recorded refund GMV" icon={Wallet} tone="blue" /><KpiCard compact label="Orders in view" value={formatNumber(kpis.orders)} note="Test orders excluded" icon={Database} tone="teal" /></section>
      <div className="chart-grid">
        <ChartPanel title="Daily refund trend" subtitle="Refunded GMV and flagged order count" className="span-2"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={refundDaily} margin={{ top: 8, right: 10, left: 2, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickFormatter={(value) => value.slice(5)} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} minTickGap={24} /><YAxis yAxisId="money" tickFormatter={formatCompactCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} width={68} /><YAxis yAxisId="orders" orientation="right" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip /><Legend /><Area yAxisId="money" type="monotone" dataKey="refundGmv" name="Refunded GMV" fill="#f0a432" stroke="#e7a233" fillOpacity={0.17} /><Line yAxisId="orders" type="monotone" dataKey="refunds" name="Refunded orders" stroke="#de6873" strokeWidth={2} dot={false} /></ComposedChart></ResponsiveContainer></ChartPanel>
        <ChartPanel title="City-wise refund analysis" subtitle="Refund rate and refunded GMV"><ResponsiveContainer width="100%" height="100%"><BarChart data={cityRefundData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis yAxisId="rate" domain={[0, 'auto']} tickFormatter={(value) => PERCENT.format(value)} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 9 }} /><YAxis yAxisId="money" orientation="right" tickFormatter={formatCompactCurrency} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 9 }} /><Tooltip /><Legend /><Bar yAxisId="rate" dataKey="refundRate" name="Refund rate" fill="#de6873" radius={[4, 4, 0, 0]} /><Line yAxisId="money" dataKey="refundGmv" name="Refunded GMV" stroke="#e7a233" strokeWidth={2} /></BarChart></ResponsiveContainer></ChartPanel>
        <ChartPanel title="Promo code performance" subtitle="Top promo and no-promo groups by order count" className="span-2"><ResponsiveContainer width="100%" height="100%"><BarChart data={promoData} margin={{ top: 8, right: 16, left: 0, bottom: 24 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="key" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} angle={-14} textAnchor="end" height={50} /><YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} /><Tooltip /><Legend /><Bar dataKey="orders" name="Orders" fill="#2878ff" radius={[4, 4, 0, 0]} /><Bar dataKey="refunds" name="Refunds" fill="#de6873" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></ChartPanel>
        <section className="panel assumption-panel"><div className="panel-heading"><div><h2>Refund impact & assumptions</h2><p>Interpretation notes for the selected data</p></div><AlertTriangle size={17} className="panel-heading-icon amber-icon" /></div><div className="assumption-list"><p><b>Signed refund amounts</b> are negative in this source. Reported refunded GMV uses the absolute amount; blank <code>refund_gmv</code> values contribute ₹0 and remain counted in Data validation.</p><p><b>Refund rate</b> is the number of rows with <code>refund_flag = true</code> divided by filtered non-test orders.</p><p><b>Revenue after refunds</b> subtracts the positive refund magnitude from net revenue. It is directional, not an accounting reconciliation.</p></div></section>
      </div>
    </>
  )
}

function ExperimentPage({ rows, summary }) {
  const control = summary.control || {}
  const treatment = summary.free_delivery || {}
  const selectedGroups = Object.keys(summary)
  const comparisons = [
    { label: 'Total orders', key: 'orders', format: formatNumber },
    { label: 'Average GMV per order', key: 'averageGmv', format: (value) => formatCurrency(value, true) },
    { label: 'Average net revenue per order', key: 'averageNetRevenue', format: (value) => formatCurrency(value, true) },
    { label: 'Average final CM per order', key: 'averageFinalCm', format: (value) => formatCurrency(value, true) },
    { label: 'Average delivery fee', key: 'averageDeliveryFee', format: (value) => formatCurrency(value, true) },
    { label: 'Refund rate', key: 'refundRate', format: (value) => PERCENT.format(value || 0) },
    { label: 'On-time delivery rate', key: 'onTimeRate', format: (value) => PERCENT.format(value || 0) },
    { label: 'Average store cost per order', key: 'averageStoreCost', format: (value) => formatCurrency(value, true) },
  ]
  const profitDifference = control.averageFinalCm ? ((treatment.averageFinalCm - control.averageFinalCm) / Math.abs(control.averageFinalCm)) * 100 : null
  const revenueDifference = control.averageNetRevenue ? ((treatment.averageNetRevenue - control.averageNetRevenue) / Math.abs(control.averageNetRevenue)) * 100 : null
  return (
    <>
      <div className="experiment-banner"><div className="experiment-mark"><FlaskConical size={20} /></div><div><b>Free delivery experiment</b><span>Independent cohort analysis · {formatNumber(countOrders(rows))} filtered records · {selectedGroups.length} group{selectedGroups.length === 1 ? '' : 's'} present</span></div><div className="experiment-caveat">Association only. No causal or statistical significance claim is made.</div></div>
      <div className="comparison-grid">{comparisons.map((metric) => <MetricComparison key={metric.key} metric={metric.label} control={control[metric.key] || 0} treatment={treatment[metric.key] || 0} formatter={metric.format} />)}</div>
      <section className="panel experiment-readout"><div className="panel-heading"><div><h2>What the comparison says</h2><p>Observed differences for the current experiment filters</p></div><Activity size={17} className="panel-heading-icon" /></div><div className="readout-columns"><div className="readout-callout"><span>Final contribution / order</span><strong className={profitDifference === null ? '' : profitDifference >= 0 ? 'positive' : 'negative'}>{profitDifference === null ? 'Baseline unavailable' : `${profitDifference >= 0 ? '+' : ''}${profitDifference.toFixed(1)}%`}</strong><p>{profitDifference === null ? 'Control group has no usable baseline.' : `Free delivery shows ${profitDifference >= 0 ? 'higher' : 'lower'} average final contribution per order in this filtered sample.`}</p></div><div className="readout-callout"><span>Net revenue / order</span><strong className={revenueDifference === null ? '' : revenueDifference >= 0 ? 'positive' : 'negative'}>{revenueDifference === null ? 'Baseline unavailable' : `${revenueDifference >= 0 ? '+' : ''}${revenueDifference.toFixed(1)}%`}</strong><p>{revenueDifference === null ? 'Control group has no usable baseline.' : `Free delivery shows ${revenueDifference >= 0 ? 'higher' : 'lower'} average net revenue per order in this filtered sample.`}</p></div><div className="readout-note"><AlertTriangle size={17} /><p>Group differences are descriptive associations only. Random assignment, sample-size adequacy, and test-design details are not established in the supplied files, so this dashboard does not infer causation or statistical significance.</p></div></div></section>
      <section className="panel experiment-data"><div className="panel-heading"><div><h2>Experiment cohort summary</h2><p>Experiment rows remain separate from the order fact dataset</p></div></div><div className="table-wrap"><table><thead><tr><th>Experiment group</th><th>Orders</th><th>Avg GMV</th><th>Avg net revenue</th><th>Avg final CM</th><th>Refund rate</th><th>On time</th></tr></thead><tbody>{Object.entries(summary).map(([key, value]) => <tr key={key}><td><span className={`group-pill ${key === 'free_delivery' ? 'treatment' : ''}`}>{titleCase(key)}</span></td><td>{formatNumber(value.orders)}</td><td>{formatCurrency(value.averageGmv, true)}</td><td>{formatCurrency(value.averageNetRevenue, true)}</td><td className={value.averageFinalCm < 0 ? 'negative' : ''}>{formatCurrency(value.averageFinalCm, true)}</td><td>{PERCENT.format(value.refundRate)}</td><td>{PERCENT.format(value.onTimeRate)}</td></tr>)}</tbody></table>{!Object.keys(summary).length && <EmptyChart />}</div></section>
    </>
  )
}

function CityPage({ cityData }) {
  return (
    <>
      <div className="city-summary-strip"><div><span>Cities in view</span><b>{cityData.length}</b></div><div><span>Highest GMV</span><b>{cityData[0]?.key || '—'}</b></div><div><span>Top city contribution</span><b>{formatCurrency([...cityData].sort((left, right) => right.finalCm - left.finalCm)[0]?.finalCm || 0)}</b></div><div><span>Combined orders</span><b>{formatNumber(cityData.reduce((sum, city) => sum + city.orders, 0))}</b></div></div>
      <section className="panel city-table-panel"><div className="panel-heading"><div><h2>City scorecard</h2><p>All values respond to the filters above</p></div><MapPin size={17} className="panel-heading-icon" /></div><div className="table-wrap"><table><thead><tr><th>City</th><th>Orders</th><th>GMV</th><th>Net revenue</th><th>Final contribution</th><th>CM %</th><th>Refund rate</th><th>On-time</th><th>Avg rider cost</th></tr></thead><tbody>{cityData.map((city) => <tr key={city.key}><td className="city-name">{city.key}</td><td>{formatNumber(city.orders)}</td><td>{formatCurrency(city.gmv)}</td><td>{formatCurrency(city.netRevenue)}</td><td className={city.finalCm < 0 ? 'negative' : 'positive'}>{formatCurrency(city.finalCm)}</td><td>{PERCENT.format(city.cmPercent)}</td><td><span className={city.refundRate > 0.08 ? 'warning-text' : ''}>{PERCENT.format(city.refundRate)}</span></td><td>{PERCENT.format(city.onTimeRate)}</td><td>{formatCurrency(city.averageRiderCost, true)}</td></tr>)}</tbody></table>{!cityData.length && <EmptyChart />}</div></section>
    </>
  )
}

function ExplorerPage({ rows, total, search, setSearch, sortColumn, sortDirection, changeSort, pageNumber, setPageNumber, pageCount, pageSize, setPageSize, exportRows, quality, warnings, loading, loadError }) {
  const SortIcon = sortDirection === 'asc' ? ArrowUp : ArrowDown
  const missingOrderValues = Object.values(quality?.missing || {}).reduce((sum, count) => sum + count, 0)
  const missingExperimentValues = Object.values(quality?.missingExperiment || {}).reduce((sum, count) => sum + count, 0)
  const negativeMoneyValues = (quality?.negativeMoneyValues || 0) + (quality?.negativeExperimentMoneyValues || 0)
  const refundValueBlanks = (quality?.missing?.refund_gmv || 0) + (quality?.missingExperiment?.refund_gmv || 0)
  return (
    <>
      <div className="explorer-toolbar"><div className="record-count"><Database size={16} /><b>{formatNumber(total)}</b><span>records match the current filters</span></div><div className="explorer-actions"><label className="search-box"><Search size={16} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPageNumber(1) }} placeholder="Search visible columns" /><kbd>Search</kbd>{search && <button onClick={() => { setSearch(''); setPageNumber(1) }} aria-label="Clear search"><X size={14} /></button>}</label><button className="export-button" onClick={exportRows}><Download size={15} /> Export filtered CSV</button></div></div>
      {loading && <div className="upload-progress"><span className="spinner small" /> Loading full source rows and validation profile for the explorer.</div>}
      {loadError && <div className="notice error-notice"><AlertTriangle size={16} />{loadError}</div>}
      <section className="panel explorer-panel">
        <div className="table-wrap explorer-wrap">
          <table className="data-table">
            <thead><tr>{SELECTED_COLUMNS.map((column) => <th key={column}><button className="sort-button" onClick={() => changeSort(column)}>{titleCase(column)}{sortColumn === column && <SortIcon size={13} />}</button></th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={`${row.order_id || 'row'}-${index}`} className={booleanValue(row.is_test) ? 'test-row' : ''}>{SELECTED_COLUMNS.map((column) => <td key={column}>{formatCell(row[column], column)}</td>)}</tr>)}</tbody>
          </table>
          {!rows.length && <EmptyChart text={loading ? 'Preparing the raw-data table…' : loadError ? 'Use Upload orders and Upload experiment to load the explorer.' : 'No records match this search and filter combination.'} />}
        </div>
        <div className="table-pagination">
          <span>Showing {total ? formatNumber((pageNumber - 1) * pageSize + 1) : 0}–{formatNumber(Math.min(pageNumber * pageSize, total))} of {formatNumber(total)}</span>
          <div className="pagination-controls">
            <label>Rows <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPageNumber(1) }}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option><option value={250}>250</option></select></label>
            <button className="icon-button" disabled={pageNumber <= 1} onClick={() => setPageNumber((value) => Math.max(1, value - 1))} aria-label="Previous page"><ChevronLeft size={17} /></button>
            <span>Page {pageNumber} of {pageCount}</span>
            <button className="icon-button" disabled={pageNumber >= pageCount} onClick={() => setPageNumber((value) => Math.min(pageCount, value + 1))} aria-label="Next page"><ChevronRight size={17} /></button>
          </div>
        </div>
      </section>
      <section className="panel validation-panel">
        <div className="panel-heading"><div><h2>Data validation</h2><p>Checks cover both source files; test rows remain visible here and in the explorer.</p></div><CheckCircle2 size={17} className="panel-heading-icon" /></div>
        <div className="validation-grid">
          <ValidationStat label="Order rows" value={formatNumber(quality?.orderCount || 0)} />
          <ValidationStat label="Experiment rows" value={formatNumber(quality?.experimentCount || 0)} />
          <ValidationStat label="Test orders excluded" value={formatNumber(quality?.testOrders || 0)} />
          <ValidationStat label="Order missing cells" value={formatNumber(missingOrderValues)} warning={missingOrderValues > 0} />
          <ValidationStat label="Experiment missing cells" value={formatNumber(missingExperimentValues)} warning={missingExperimentValues > 0} />
          <ValidationStat label="Duplicate order IDs" value={formatNumber(quality?.duplicateOrderIds || 0)} warning={quality?.duplicateOrderIds > 0} />
          <ValidationStat label="Invalid dates" value={formatNumber(quality?.invalidDates || 0)} note={`Orders ${formatNumber(quality?.orderInvalidDates || 0)} · experiment ${formatNumber(quality?.experimentInvalidDates || 0)}`} warning={quality?.invalidDates > 0} />
          <ValidationStat label="Negative monetary cells" value={formatNumber(negativeMoneyValues)} note="Orders + experiment" warning={negativeMoneyValues > 0} />
          <ValidationStat label="Signed refund rows" value={formatNumber(quality?.negativeRefundValues || 0)} note="Negative refund_gmv is expected" />
          <ValidationStat label="Invalid boolean cells" value={formatNumber(quality?.invalidBooleanValues || 0)} warning={quality?.invalidBooleanValues > 0} />
          <ValidationStat label="Order ID overlap" value={formatNumber(quality?.overlapOrderIds || 0)} note="Datasets stay separate" />
          <ValidationStat label="Experiment duplicate IDs" value={formatNumber(quality?.experimentDuplicateOrderIds || 0)} warning={quality?.experimentDuplicateOrderIds > 0} />
          <ValidationStat label="Missing refund amounts" value={formatNumber(refundValueBlanks)} note="Assumed ₹0 in refund GMV sums" warning={refundValueBlanks > 0} />
          <ValidationStat label="CSV parse warnings" value={formatNumber(warnings.orders + warnings.experiment)} warning={warnings.orders + warnings.experiment > 0} />
        </div>
        <details className="profile-details">
          <summary>Column profile · {Object.keys(quality?.columnTypes || {}).length} order fields · {Object.keys(quality?.experimentColumnTypes || {}).length} experiment fields</summary>
          <div className="profile-table-wrap">
            <table className="profile-table">
              <thead><tr><th>Dataset</th><th>Field</th><th>Inferred type</th><th>Missing values</th></tr></thead>
              <tbody>
                {Object.entries(quality?.columnTypes || {}).map(([field, type]) => <tr key={`orders-${field}`}><td>Orders</td><td><code>{field}</code></td><td>{type}</td><td>{formatNumber(quality.missing[field])}</td></tr>)}
                {Object.entries(quality?.experimentColumnTypes || {}).map(([field, type]) => <tr key={`experiment-${field}`}><td>Experiment</td><td><code>{field}</code></td><td>{type}</td><td>{formatNumber(quality.missingExperiment[field])}</td></tr>)}
              </tbody>
            </table>
          </div>
        </details>
        <p className="validation-note"><b>Metric assumptions:</b> on-time rate uses rows with a known boolean status; refund rate uses flagged orders divided by filtered non-test orders; negative <code>refund_gmv</code> is the source's refund sign convention, shown as a positive magnitude in refund metrics; blanks contribute ₹0. Other negative monetary values are reported, not removed.</p>
      </section>
    </>
  )
}

function ValidationStat({ label, value, note, warning = false }) {
  return <div className="validation-stat"><span className={warning ? 'validation-warning' : ''}>{warning ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}{label}</span><b>{value}</b>{note && <small>{note}</small>}</div>
}

function formatCell(value, column) {
  if (value === null || value === undefined || value === '') return <span className="missing-cell">—</span>
  if (['is_test', 'refund_flag', 'on_time'].includes(column)) {
    const parsedBoolean = booleanValue(value)
    if (parsedBoolean !== null) return <span className={`boolean-cell ${parsedBoolean ? 'true' : 'false'}`}>{parsedBoolean ? 'Yes' : 'No'}</span>
  }
  if (typeof value === 'boolean') return <span className={`boolean-cell ${value ? 'true' : 'false'}`}>{value ? 'Yes' : 'No'}</span>
  if (['gmv', 'net_revenue', 'final_cm', 'refund_gmv', 'delivery_fee', 'discount'].includes(column)) return formatCurrency(value, true)
  return String(value)
}

export default App