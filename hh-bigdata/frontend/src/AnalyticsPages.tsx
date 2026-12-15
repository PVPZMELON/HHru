import { useEffect, useState } from 'react'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '')

type SalaryRow = { name: string | null; vacancies: number; salary_share: number | null; comparable: number; median: number | null; mean: number | null; reliable: boolean }
type SalaryData = { basis: { currency: string; gross: boolean; label: string } | null; sample: { vacancies: number; comparable: number }; statistics: { median: number | null; mean: number | null; p25: number | null; p75: number | null; min: number | null; max: number | null }; by_region: SalaryRow[]; by_role: SalaryRow[] }
type SkillItem = { name: string; vacancies: number; share: number; salary: { with_skill_median: number; without_skill_median: number; difference: number; comparable_with: number; comparable_without: number } | null }
type SkillsData = { sample: { vacancies: number; skills: number }; salary_basis: { label: string; currency: string } | null; items: SkillItem[] }
type RegionItem = { region: string | null; vacancies: number; salary_disclosure_share: number | null; comparable_salary_count: number; median_salary: number | null; mean_salary: number | null; reliable_salary: boolean }
type RegionsData = { sample: { vacancies: number; regions: number }; salary_basis: { label: string; currency: string } | null; items: RegionItem[] }

export type SharedFilters = { region: string; dateFrom: string; dateTo: string }

const ANALYTICS_CACHE_TTL = 3 * 60 * 1000
const analyticsCache = new Map<string, { data: unknown; updatedAt: number }>()

function useAnalytics<T>(endpoint: string, filters: SharedFilters) {
  const params = new URLSearchParams()
  if (filters.region) params.append('region', filters.region)
  if (filters.dateFrom) params.set('date_from', filters.dateFrom)
  if (filters.dateTo) params.set('date_to', filters.dateTo)
  const url = `${API_BASE}${endpoint}${params.size ? `?${params.toString()}` : ''}`
  const cached = analyticsCache.get(url)
  const [data, setData] = useState<T | null>(() => cached ? cached.data as T : null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(() => !cached || Date.now() - cached.updatedAt >= ANALYTICS_CACHE_TTL)

  useEffect(() => {
    const existing = analyticsCache.get(url)
    if (existing && Date.now() - existing.updatedAt < ANALYTICS_CACHE_TTL) {
      setData(existing.data as T)
      setError('')
      setLoading(false)
      return
    }

    const controller = new AbortController()
    setLoading(!existing)
    fetch(url, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) {
          const body = await response.json().catch(() => null)
          throw new Error(body?.detail?.message ?? body?.detail ?? 'Ошибка загрузки аналитики')
        }
        return response.json() as Promise<T>
      })
      .then(value => {
        analyticsCache.set(url, { data: value, updatedAt: Date.now() })
        setData(value)
        setError('')
      })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })

    return () => controller.abort()
  }, [url])

  return { data, error, loading }
}
const fmt = (value: number | null | undefined, currency = 'RUB') => value == null ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value) + (currency === 'RUB' ? ' ₽' : ` ${currency}`)
const pct = (value: number | null | undefined) => value == null ? '—' : `${(value * 100).toFixed(1).replace('.', ',')}%`
const formatDate = (value: string) => new Date(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

function State({ loading, error, empty }: { loading: boolean; error: string; empty: boolean }) {
  if (loading) return <p className="loading-note">Загружаем аналитику…</p>
  if (error) return <p className="error-panel">{error}</p>
  if (empty) return <p className="empty-panel">Недостаточно данных. Сначала загрузите вакансии в базу проекта.</p>
  return null
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return <article className="kpi-card"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</article>
}

function Bars({ rows, nameKey, valueKey }: { rows: Array<Record<string, unknown>>; nameKey: string; valueKey: string }) {
  const max = Math.max(1, ...rows.map(row => Number(row[valueKey] ?? 0)))
  return <div className="analytics-bars">{rows.map((row, index) => {
    const value = Number(row[valueKey] ?? 0)
    return <div className="analytics-bar-row" key={String(row[nameKey] ?? index)}><span>{String(row[nameKey] ?? 'Не указано')}</span><div className="analytics-track"><i style={{ width: `${Math.max(2, value / max * 100)}%` }}/></div><b>{new Intl.NumberFormat('ru-RU').format(value)}</b></div>
  })}</div>
}

export function SalaryPage({ filters }: { filters: SharedFilters }) {
  const { data, error, loading } = useAnalytics<SalaryData>('/api/v1/analytics/salaries', filters)
  return <section className="analytics-page"><header className="section-heading"><div><span className="eyebrow">ВОЗНАГРАЖДЕНИЕ</span><h2>Аналитика зарплат</h2><p>Сравниваем только зарплаты одной валюты и одного типа: gross или net.</p></div></header>
    <State loading={loading} error={error} empty={!loading && !error && (!data || !data.sample.comparable)}/>
    {data && <><div className="analytics-note">Основа сравнения: {data.basis?.label ?? 'нет сопоставимой основы'} · зарплата сопоставима у {data.sample.comparable} из {data.sample.vacancies} вакансий ({data.sample.vacancies ? pct(data.sample.comparable / data.sample.vacancies) : '—'}). Сравнивайте с учётом этого охвата.</div><div className="kpi-grid analytics-kpis"><Metric label="МЕДИАНА" value={fmt(data.statistics.median, data.basis?.currency)}/><Metric label="СРЕДНЯЯ" value={fmt(data.statistics.mean, data.basis?.currency)}/><Metric label="25-Й ПЕРЦЕНТИЛЬ" value={fmt(data.statistics.p25, data.basis?.currency)}/><Metric label="75-Й ПЕРЦЕНТИЛЬ" value={fmt(data.statistics.p75, data.basis?.currency)}/></div><div className="analytics-grid"><article className="analytics-panel"><h3>Медианная зарплата по регионам</h3><div className="analytics-table-wrap"><table><thead><tr><th>Регион</th><th>Вакансий</th><th>Сопоставимо</th><th>Медиана</th><th>Надёжность</th></tr></thead><tbody>{data.by_region.map(row => <tr key={row.name}><td>{row.name ?? 'Не указан'}</td><td>{row.vacancies}</td><td>{row.comparable}</td><td>{row.reliable ? fmt(row.median, data.basis?.currency) : 'Недостаточно данных'}</td><td>{row.reliable ? 'Надёжная' : 'Малая выборка'}</td></tr>)}</tbody></table></div></article><article className="analytics-panel"><h3>Количество вакансий по профессиям</h3><Bars rows={data.by_role.slice(0, 12) as unknown as Array<Record<string, unknown>>} nameKey="name" valueKey="vacancies"/></article></div></>}
  </section>
}

export function SkillsPage({ filters }: { filters: SharedFilters }) {
  const { data, error, loading } = useAnalytics<SkillsData>('/api/v1/analytics/skills', filters)
  return <section className="analytics-page"><header className="section-heading"><div><span className="eyebrow">ВОСТРЕБОВАННОСТЬ</span><h2>Навыки рынка</h2><p>Какие компетенции чаще всего встречаются в вакансиях.</p></div></header>
    <State loading={loading} error={error} empty={!loading && !error && (!data || !data.items.length)}/>
    {data && <><div className="analytics-note">В выборке {data.sample.vacancies} вакансий · найдено упоминаний навыков: {data.sample.skills}{data.salary_basis ? ` · ${data.salary_basis.label}` : ''}</div><div className="analytics-grid"><article className="analytics-panel"><h3>Топ навыков по спросу</h3><Bars rows={data.items as unknown as Array<Record<string, unknown>>} nameKey="name" valueKey="vacancies"/></article><article className="analytics-panel"><h3>Сравнение зарплат</h3><div className="analytics-table-wrap"><table><thead><tr><th>Навык</th><th>Доля вакансий</th><th>Медиана с навыком</th><th>Без навыка</th></tr></thead><tbody>{data.items.map(item => <tr key={item.name}><td>{item.name}</td><td>{pct(item.share)}</td><td>{item.salary ? fmt(item.salary.with_skill_median, data.salary_basis?.currency) : 'Мало данных'}</td><td>{item.salary ? fmt(item.salary.without_skill_median, data.salary_basis?.currency) : 'Мало данных'}</td></tr>)}</tbody></table></div><p className="analytics-footnote">Сравнение зарплат показывается только при достаточном количестве вакансий в обеих группах.</p></article></div></>}
  </section>
}

export function GeographyPage({ filters }: { filters: SharedFilters }) {
  const { data, error, loading } = useAnalytics<RegionsData>('/api/v1/analytics/regions', filters)
  return <section className="analytics-page"><header className="section-heading"><div><span className="eyebrow">РАСПРЕДЕЛЕНИЕ СПРОСА</span><h2>География вакансий</h2><p>Распределение объявлений и сопоставимых зарплат по регионам.</p></div></header>
    <State loading={loading} error={error} empty={!loading && !error && (!data || !data.items.length)}/>
    {data && <><div className="kpi-grid analytics-kpis"><Metric label="ВАКАНСИЙ" value={data.sample.vacancies.toLocaleString('ru-RU')}/><Metric label="РЕГИОНОВ" value={data.sample.regions.toLocaleString('ru-RU')}/><Metric label="ОСНОВА ЗАРПЛАТ" value={data.salary_basis?.label ?? 'Нет данных'}/></div><div className="analytics-grid"><article className="analytics-panel"><h3>Рейтинг регионов по числу вакансий</h3><Bars rows={data.items as unknown as Array<Record<string, unknown>>} nameKey="region" valueKey="vacancies"/></article><article className="analytics-panel"><h3>Зарплаты по регионам</h3><div className="analytics-table-wrap"><table><thead><tr><th>Регион</th><th>Вакансий</th><th>Зарплата</th><th>Доля с зарплатой</th></tr></thead><tbody>{data.items.map(item => <tr key={item.region}><td>{item.region ?? 'Не указан'}</td><td>{item.vacancies}</td><td>{item.reliable_salary ? fmt(item.median_salary, data.salary_basis?.currency) : 'Малая выборка'}</td><td>{pct(item.salary_disclosure_share)}</td></tr>)}</tbody></table></div></article></div></>}
  </section>
}


type ForecastData = {
  sample: { vacancies: number; days: number }
  forecast: { available: boolean; reason: string | null; horizon_days: number; history: Array<{ date: string; count: number }>; items: Array<{ date: string; value: number; low: number; high: number }>; backtest: { mae: number; naive_mae: number | null; holdout_days: number; better_than_naive: boolean } | null }
  skill_trends: Array<{ skill: string; share_previous: number; share_recent: number; change_pp: number; count_previous: number; count_recent: number }>
}


function ForecastChart({ history, forecast }: { history: ForecastData['forecast']['history']; forecast: ForecastData['forecast']['items'] }) {
  const actual = history.slice(-14)
  const allValues = [...actual.map(item => item.count), ...forecast.map(item => item.value), ...forecast.map(item => item.high)]
  if (!allValues.length) return null
  const max = Math.max(...allValues, 1)
  const width = 560
  const x = (index: number) => 40 + index * width / Math.max(actual.length + forecast.length - 1, 1)
  const y = (value: number) => 190 - value / max * 155
  const actualPoints = actual.map((item, index) => x(index) + ',' + y(item.count)).join(' ')
  const forecastPoints = forecast.map((item, index) => x(actual.length - 1 + index) + ',' + y(item.value)).join(' ')
  const upper = forecast.map((item, index) => x(actual.length - 1 + index) + ',' + y(item.high))
  const lower = forecast.map((item, index) => x(actual.length - 1 + index) + ',' + y(item.low)).reverse()
  return <svg viewBox="0 0 620 230" role="img" aria-label="История и прогноз числа публикаций" className="analytics-line-chart">
    <line x1="40" y1="190" x2="600" y2="190" stroke="#dfe6dc"/><line x1="40" y1="20" x2="40" y2="190" stroke="#dfe6dc"/>
    {forecast.length > 0 && <polygon points={[...upper, ...lower].join(' ')} fill="#c8e39b" opacity=".42"/>}
    <polyline points={actualPoints} fill="none" stroke="#668d35" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
    <polyline points={forecastPoints} fill="none" stroke="#d39a45" strokeWidth="3" strokeDasharray="6 5" strokeLinejoin="round" strokeLinecap="round"/>
    <text x="42" y="215" fontSize="10" fill="currentColor">Факт</text><line x1="75" y1="211" x2="105" y2="211" stroke="#668d35" strokeWidth="3"/>
    <text x="125" y="215" fontSize="10" fill="currentColor">Прогноз</text><line x1="180" y1="211" x2="210" y2="211" stroke="#d39a45" strokeWidth="3" strokeDasharray="5 4"/>
    <text x="235" y="215" fontSize="10" fill="currentColor">Диапазон неопределённости</text>
  </svg>
}
\nexport function ForecastPage({ filters }: { filters: SharedFilters }) {
  const { data, error, loading } = useAnalytics<ForecastData>('/api/v1/analytics/forecast', filters)
  return <section className="analytics-page"><header className="section-heading"><div><span className="eyebrow">ДИНАМИКА И ТРЕНДЫ</span><h2>Прогноз рынка</h2><p>Оценка ежедневного потока публикаций и изменения спроса на навыки.</p></div></header>
    <State loading={loading} error={error} empty={!loading && !error && !data?.sample.vacancies}/>
    {data && <><div className="analytics-note">В выборке {data.sample.vacancies} вакансий · история охватывает {data.sample.days} дней. Прогноз относится к данным проекта, а не ко всему рынку.</div>
      {!data.forecast.available ? <p className="empty-panel">Прогноз пока недоступен: {data.forecast.reason}. Продолжайте регулярно собирать вакансии, чтобы накопить историю.</p> : <><div className="kpi-grid analytics-kpis"><Metric label={`ПРОГНОЗ НА ${data.forecast.horizon_days} ДНЕЙ`} value={Math.round(data.forecast.items.reduce((sum, item) => sum + item.value, 0)).toLocaleString('ru-RU')}/><Metric label="СРЕДНЯЯ ОШИБКА (MAE)" value={data.forecast.backtest ? data.forecast.backtest.mae.toFixed(1).replace('.', ',') : '—'} note={`Вакансий в день · проверка на ${data.forecast.backtest?.holdout_days ?? '—'} днях; меньше — точнее`}/><Metric label="СРАВНЕНИЕ С ПРОСТЫМ ПРОГНОЗОМ" value={data.forecast.backtest?.naive_mae == null ? '—' : data.forecast.backtest.better_than_naive ? 'Лучше' : 'Не лучше'} note={data.forecast.backtest?.naive_mae == null ? 'Недостаточно данных для сравнения' : `MAE простой модели: ${data.forecast.backtest.naive_mae.toFixed(1).replace('.', ',')} вакансий в день`}/></div><article className="analytics-panel"><h3>История публикаций и прогноз</h3><ForecastChart history={data.forecast.history} forecast={data.forecast.items}/><p className="analytics-footnote">Факт — уже опубликованные вакансии. Прогнозный диапазон показывает возможные нижнее и верхнее значения, а не гарантию.</p><div className="analytics-table-wrap"><table><thead><tr><th>Дата</th><th>Факт / прогноз</th><th>Нижняя граница</th><th>Верхняя граница</th></tr></thead><tbody>{data.forecast.history.slice(-14).map(row => <tr key={row.date}><td>{formatDate(row.date)}</td><td>{row.count}</td><td>—</td><td>—</td></tr>)}{data.forecast.items.map(row => <tr key={row.date}><td>{formatDate(row.date)}</td><td>{Math.round(row.value)}</td><td>{Math.round(row.low)}</td><td>{Math.round(row.high)}</td></tr>)}</tbody></table></div></article></>}
      <article className="analytics-panel trend-panel"><h3>Изменение спроса на навыки</h3>{data.skill_trends.length ? <div className="analytics-table-wrap"><table><thead><tr><th>Навык</th><th>Предыдущий период</th><th>Последний период</th><th>Изменение, п.п.</th></tr></thead><tbody>{data.skill_trends.map(row => <tr key={row.skill}><td>{row.skill}</td><td>{pct(row.share_previous)}</td><td>{pct(row.share_recent)}</td><td>{row.change_pp > 0 ? '+' : ''}{row.change_pp.toFixed(1).replace('.', ',')}</td></tr>)}</tbody></table></div> : <p className="analytics-footnote">Тренд появится, когда в каждом из двух соседних 14-дневных периодов будет достаточно вакансий.</p>}</article>
    </>}
  </section>
}

export function LearningPage({ filters, onSearchSkill }: { filters: SharedFilters; onSearchSkill: (skill: string) => void }) {
  const { data, error, loading } = useAnalytics<SkillsData>('/api/v1/analytics/skills', filters)
  return <section className="analytics-page"><header className="section-heading"><div><span className="eyebrow">ПЛАН РАЗВИТИЯ</span><h2>Что изучать</h2><p>Приоритеты обучения на основе частоты навыков в вакансиях текущей выборки.</p></div></header>
    <State loading={loading} error={error} empty={!loading && !error && (!data || !data.items.length)}/>
    {data && <><div className="analytics-note">Это план исследования спроса, а не персональная рекомендация. Частота навыка не показывает его сложность или порядок изучения. Анализируем {data.sample.vacancies} вакансий.</div><div className="learning-phases"><article><span>ШАГ 1</span><strong>Начать с востребованных</strong><p>Три навыка с наибольшим числом вакансий в выбранной выборке.</p></article><article><span>ШАГ 2</span><strong>Расширить базу</strong><p>Следующие четыре навыка по частоте упоминаний.</p></article><article><span>ШАГ 3</span><strong>Выбрать специализацию</strong><p>Дополнительные навыки для дальнейшего изучения.</p></article></div><div className="learning-list">{data.items.slice(0, 12).map((item, index) => <article className="learning-card" key={item.name}><span className="learning-rank">{String(index + 1).padStart(2, '0')}</span><div><h3>{item.name}</h3><p>Встречается в {item.vacancies} вакансиях · {pct(item.share)} выборки</p></div><span className="learning-priority">{index < 3 ? 'Шаг 1 · высокий спрос' : index < 7 ? 'Шаг 2 · база' : 'Шаг 3 · специализация'}</span><a className="learning-resource" href={`https://www.google.com/search?q=${encodeURIComponent(`${item.name} обучение курс`)}`} target="_blank" rel="noreferrer">Найти материалы ↗</a><button className="outline-button" onClick={() => onSearchSkill(item.name)}>Найти вакансии</button></article>)}</div></>}
  </section>
}


type QualityData = {
  total_vacancies: number
  missing: Array<{ field: string; count: number; share: number }>
  sources: Array<{ data_origin: string; vacancies: number; first_loaded: string | null; last_seen: string | null }>
  latest_issues: Array<{ type: string; count: number }>
  runs: Array<{ id: number; started_at: string | null; finished_at: string | null; status: string; data_origin: string; source_description: string; fetched_count: number; valid_count: number; rejected_count: number; inserted_count: number; updated_count: number; unchanged_count: number; error_message: string | null }>
}

export function QualityPage() {
  const { data, error, loading } = useAnalytics<QualityData>('/api/v1/quality', { region: '', dateFrom: '', dateTo: '' })
  return <section className="analytics-page"><header className="section-heading"><div><span className="eyebrow">КОНТРОЛЬ ДАННЫХ</span><h2>Качество и ETL</h2><p>Пропуски, источники и история сборов доступны для просмотра. Обновление данных запускает администратор.</p></div></header>
    <State loading={loading} error={error} empty={!loading && !error && !data?.total_vacancies}/>
    {data && <><div className="kpi-grid analytics-kpis"><Metric label="ВАКАНСИЙ В БАЗЕ" value={data.total_vacancies.toLocaleString('ru-RU')}/><Metric label="ИСТОЧНИКОВ" value={data.sources.length.toLocaleString('ru-RU')}/><Metric label="ЗАПУСКОВ ETL" value={data.runs.length.toLocaleString('ru-RU')}/><Metric label="ПРОБЛЕМ В ПОСЛЕДНЕМ ЗАПУСКЕ" value={data.latest_issues.reduce((sum, item) => sum + item.count, 0).toLocaleString('ru-RU')}/></div>
      <div className="analytics-grid"><article className="analytics-panel"><h3>Пропуски и полнота данных</h3><div className="analytics-table-wrap"><table><thead><tr><th>Поле</th><th>Пропусков</th><th>Доля</th></tr></thead><tbody>{data.missing.map(row => <tr key={row.field}><td>{row.field}</td><td>{row.count}</td><td>{pct(row.share)}</td></tr>)}</tbody></table></div></article><article className="analytics-panel"><h3>Источники вакансий</h3><div className="analytics-table-wrap"><table><thead><tr><th>Источник</th><th>Вакансий</th><th>Последнее обновление</th></tr></thead><tbody>{data.sources.map(row => <tr key={row.data_origin}><td>{row.data_origin}</td><td>{row.vacancies}</td><td>{row.last_seen ? new Date(row.last_seen).toLocaleString('ru-RU') : '—'}</td></tr>)}</tbody></table></div><h3 className="subheading">Проблемы последнего запуска</h3>{data.latest_issues.length ? data.latest_issues.map(item => <p className="issue-line" key={item.type}>{item.type}<b>{item.count}</b></p>) : <p className="analytics-footnote">Проблемы качества не зафиксированы.</p>}</article></div>
      <article className="analytics-panel trend-panel"><h3>История запусков ETL</h3><div className="analytics-table-wrap"><table><thead><tr><th>Запуск</th><th>Дата</th><th>Статус</th><th>Получено</th><th>Новых</th><th>Обновлено</th><th>Ошибки</th></tr></thead><tbody>{data.runs.map(run => <tr key={run.id}><td>#{run.id}</td><td>{run.started_at ? new Date(run.started_at).toLocaleString('ru-RU') : '—'}</td><td>{run.status}</td><td>{run.fetched_count}</td><td>{run.inserted_count}</td><td>{run.updated_count}</td><td>{run.error_message ?? '—'}</td></tr>)}</tbody></table></div></article>
    </>}
  </section>
}
