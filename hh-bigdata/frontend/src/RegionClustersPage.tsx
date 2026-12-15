import { useEffect, useState } from 'react'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '')
type Filters = { region: string; dateFrom: string; dateTo: string }
type Item = { region: string; cluster: number; vacancies: number; salary_median: number | null; salary_sample: number; salary_reliable: boolean; salary_disclosure_share: number | null }
type Cluster = { cluster: number; regions: number; vacancies: number; median_vacancies: number; median_salary: number | null; salary_reliable_regions: number }
type Data = { available: boolean; reason?: string; algorithm?: string; k?: number; silhouette?: number; features?: string[]; standardization?: string; salary_basis?: string | null; note?: string; items: Item[]; clusters: Cluster[] }

const money = (value: number | null) => value == null ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value) + ' ₽'
const percent = (value: number | null) => value == null ? '—' : (value * 100).toFixed(1).replace('.', ',') + '%'

export default function RegionClustersPage({ filters }: { filters: Filters }) {
  const params = new URLSearchParams()
  if (filters.region) params.append('region', filters.region)
  if (filters.dateFrom) params.set('date_from', filters.dateFrom)
  if (filters.dateTo) params.set('date_to', filters.dateTo)
  const url = API_BASE + '/api/v1/analytics/region-clusters' + (params.size ? '?' + params.toString() : '')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    fetch(url, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) {
          const body = await response.json().catch(() => null)
          throw new Error(body?.detail?.message ?? body?.detail ?? 'Ошибка кластеризации')
        }
        return response.json() as Promise<Data>
      })
      .then(setData)
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Ошибка загрузки') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [url])

  return <section className="analytics-page">
    <header className="section-heading"><div><span className="eyebrow">МНОГОМЕРНЫЙ АНАЛИЗ</span><h2>Кластеризация регионов</h2><p>Группировка регионов со схожими характеристиками рынка труда методом k-means.</p></div></header>
    {loading && <p className="loading-note">Рассчитываем кластеры регионов…</p>}
    {error && <p className="error-panel">{error}</p>}
    {data && !data.available && <p className="empty-panel">{data.reason}</p>}
    {data?.available && <>
      <div className="analytics-note">Алгоритм: {data.algorithm} · кластеров: {data.k} · коэффициент силуэта: {data.silhouette?.toFixed(3).replace('.', ',')} · зарплатная основа: {data.salary_basis ?? 'не определена'}.</div>
      <div className="kpi-grid analytics-kpis">
        <article className="kpi-card"><span>КЛАСТЕРОВ</span><strong>{data.k}</strong></article>
        <article className="kpi-card"><span>РЕГИОНОВ</span><strong>{data.items.length}</strong></article>
        <article className="kpi-card"><span>КАЧЕСТВО РАЗДЕЛЕНИЯ</span><strong>{data.silhouette?.toFixed(3).replace('.', ',')}</strong><small>Ближе к 1 — лучше разделены группы</small></article>
      </div>
      <div className="analytics-grid">
        {data.clusters.map(cluster => <article className="analytics-panel" key={cluster.cluster}>
          <h3>Кластер {cluster.cluster}</h3>
          <div className="kpi-grid">
            <article className="kpi-card"><span>РЕГИОНОВ</span><strong>{cluster.regions}</strong></article>
            <article className="kpi-card"><span>ВАКАНСИЙ</span><strong>{cluster.vacancies.toLocaleString('ru-RU')}</strong></article>
            <article className="kpi-card"><span>МЕДИАНА ЗАРПЛАТ</span><strong>{money(cluster.median_salary)}</strong></article>
          </div>
          <p className="analytics-footnote">Регионов с надёжной зарплатной выборкой: {cluster.salary_reliable_regions}.</p>
          <div className="cluster-region-list">{data.items.filter(item => item.cluster === cluster.cluster).map(item => <span key={item.region}>{item.region}</span>)}</div>
        </article>)}
      </div>
      <article className="analytics-panel trend-panel"><h3>Распределение регионов по кластерам</h3>
        <div className="analytics-table-wrap"><table><thead><tr><th>Регион</th><th>Кластер</th><th>Вакансий</th><th>Медиана зарплаты</th><th>Выборка зарплат</th><th>Доля с зарплатой</th></tr></thead>
          <tbody>{[...data.items].sort((a,b) => a.cluster-b.cluster || b.vacancies-a.vacancies).map(item => <tr key={item.region}><td>{item.region}</td><td>{item.cluster}</td><td>{item.vacancies}</td><td>{item.salary_reliable ? money(item.salary_median) : 'Малая выборка'}</td><td>{item.salary_sample}</td><td>{percent(item.salary_disclosure_share)}</td></tr>)}</tbody>
        </table></div>
        <p className="analytics-footnote">{data.note}</p>
      </article>
      <article className="analytics-panel trend-panel"><h3>Математическая модель</h3>
        <p className="analytics-footnote">Признаки: {data.features?.join('; ')}. Перед расчётом каждый признак стандартизируется: z = (x − μ) / σ. K-means минимизирует сумму квадратов расстояний до центров кластеров: J = Σᵢ ||xᵢ − μₖ(i)||². Число кластеров выбирается по максимальному коэффициенту силуэта среди k = 2…4.</p>
      </article>
    </>}
  </section>
}
