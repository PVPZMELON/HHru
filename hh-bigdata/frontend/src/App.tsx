import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { SharedFilters } from './AnalyticsPages'

const SalaryPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.SalaryPage })))
const SkillsPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.SkillsPage })))
const GeographyPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.GeographyPage })))
const RegionClustersPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.RegionClustersPage })))
const ForecastPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.ForecastPage })))
const LearningPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.LearningPage })))
const QualityPage = lazy(() => import('./AnalyticsPages').then(module => ({ default: module.QualityPage })))

const preloadAnalytics = () => { void import('./AnalyticsPages') }
import {
  Activity, ArrowUpRight, BriefcaseBusiness, ChartNoAxesCombined,
  Database, GraduationCap, Heart, LogOut, MapPinned, Search, Sparkles, UserRound, Wallet, X,
} from 'lucide-react'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '')

type ApiState = 'checking' | 'online' | 'offline'
type Page = 'Обзор' | 'Каталог вакансий' | 'Зарплаты' | 'Навыки' | 'География' | 'Кластеры регионов' | 'Что выучить' | 'Прогноз' | 'Качество данных' | 'Личный кабинет'
type Account = { id: number; email: string; display_name: string | null }

type Overview = {
  sample: { vacancies: number; employers: number }
  salary: { currency: string | null; gross: boolean | null; comparable_count: number; median: number | null; mean: number | null }
  salary_disclosure: { count: number; share: number }
  top_skill: { name: string | null; vacancies: number }
}

type Vacancy = {
  id: number
  title: string
  employer_name: string | null
  region_name: string | null
  role_name: string | null
  experience: string | null
  employment: string | null
  schedule: string | null
  salary: { from: number | null; to: number | null; currency: string | null; gross: boolean | null; kind: string | null }
  published_at: string | null
  url: string | null
  data_origin: string
  skills: string[]
}
type FavoriteVacancy = Vacancy & { status: 'saved' | 'planned' | 'applied' | 'interview' | 'offer' | 'rejected'; note: string | null }

type CatalogResponse = { items: Vacancy[]; total: number; page: number; page_size: number }
type Facets = { experience: string[]; employment: string[]; schedules: string[]; skills: string[] }
type FilterOptions = { regions: string[]; roles: string[]; origins: string[]; date_min: string | null; date_max: string | null; last_updated: string | null; total: number }
type SavedSearch = { id: number; name: string; search_text: string; region: string; date_from: string; date_to: string; experience: string; employment: string; schedule: string; skill: string; salary_min_rub: number | null; salary_max_rub: number | null; salary_only: boolean; sort: string }

const navigation: { label: Page; icon: typeof ChartNoAxesCombined }[] = [
  { label: 'Обзор', icon: ChartNoAxesCombined },
  { label: 'Зарплаты', icon: Wallet },
  { label: 'Навыки', icon: Sparkles },
  { label: 'География', icon: MapPinned },
  { label: 'Кластеры регионов', icon: ChartNoAxesCombined },
  { label: 'Что выучить', icon: GraduationCap },
  { label: 'Прогноз', icon: Activity },
  { label: 'Каталог вакансий', icon: BriefcaseBusiness },
  { label: 'Качество данных', icon: Database },
]

const money = (value: number | null, currency: string | null) => {
  if (value === null) return 'Не указана'
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value) + (currency === 'RUB' ? ' ₽' : currency ? ` ${currency}` : '')
}

function App() {
  const [apiState, setApiState] = useState<ApiState>('checking')
  const [page, setPage] = useState<Page>('Обзор')
  const [overview, setOverview] = useState<Overview | null>(null)
  const [overviewError, setOverviewError] = useState('')
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null)
  const [catalogError, setCatalogError] = useState('')
  const [facets, setFacets] = useState<Facets>({ experience: [], employment: [], schedules: [], skills: [] })
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({ regions: [], roles: [], origins: [], date_min: null, date_max: null, last_updated: null, total: 0 })
  const [query, setQuery] = useState('')
  const [region, setRegion] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [experience, setExperience] = useState('')
  const [employment, setEmployment] = useState('')
  const [schedule, setSchedule] = useState('')
  const [skill, setSkill] = useState('')
  const [salaryMin, setSalaryMin] = useState('')
  const [salaryMax, setSalaryMax] = useState('')
  const [salaryOnly, setSalaryOnly] = useState(false)
  const [sort, setSort] = useState('published_desc')
  const [pageNumber, setPageNumber] = useState(1)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [favoriteIds, setFavoriteIds] = useState<number[]>([])
  const [favoriteItems, setFavoriteItems] = useState<FavoriteVacancy[]>([])
  const [accountError, setAccountError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [accountLoading, setAccountLoading] = useState(false)
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([])

  const loadFavorites = async () => {
    const response = await fetch(`${API_BASE}/api/v1/me/favorites`, { credentials: 'include' })
    if (!response.ok) throw new Error('Не удалось загрузить избранное')
    const data = await response.json() as { items: FavoriteVacancy[] }
    setFavoriteItems(data.items)
    setFavoriteIds(data.items.map((item) => item.id))
  }

  const loadSavedSearches = async () => {
    const response = await fetch(`${API_BASE}/api/v1/me/saved-searches`, { credentials: 'include' })
    if (!response.ok) throw new Error('Не удалось загрузить сохранённые поиски')
    const data = await response.json() as { items: SavedSearch[] }
    setSavedSearches(data.items)
  }

  useEffect(() => {
    fetch(`${API_BASE}/api/v1/auth/me`, { credentials: 'include' })
      .then((response) => response.ok ? response.json() as Promise<Account> : null)
      .then((user) => { if (user) { setAccount(user); void loadFavorites().catch(() => undefined) } })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_BASE}/api/v1/filters/options`, { signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error('Не удалось загрузить фильтры'); return response.json() as Promise<FilterOptions> })
      .then(setFilterOptions)
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  const toggleFavorite = async (vacancyId: number) => {
    if (!account) { setAuthOpen(true); return }
    setAccountError('')
    const removing = favoriteIds.includes(vacancyId)
    const response = await fetch(`${API_BASE}/api/v1/me/favorites/${vacancyId}`, {
      method: removing ? 'DELETE' : 'POST', credentials: 'include',
    })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      setAccountError(body?.detail ?? 'Не удалось изменить избранное')
      return
    }
    setActionNotice(removing ? 'Вакансия удалена из избранного.' : 'Вакансия добавлена в избранное.')
    if (removing) {
      setFavoriteIds((ids) => ids.filter((id) => id !== vacancyId))
      setFavoriteItems((items) => items.filter((item) => item.id !== vacancyId))
    } else {
      setFavoriteIds((ids) => [...ids, vacancyId])
      try { await loadFavorites() } catch { /* next profile visit can reload the list */ }
    }
  }

  const updateFavorite = async (favorite: FavoriteVacancy, status: FavoriteVacancy['status'], note: string) => {
    const response = await fetch(`${API_BASE}/api/v1/me/favorites/${favorite.id}`, {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note }),
    })
    if (!response.ok) { setAccountError('Не удалось сохранить изменения карточки'); return }
    setFavoriteItems((items) => items.map((item) => item.id === favorite.id ? { ...item, status, note: note || null } : item))
    setActionNotice('Изменения сохранены.')
  }

  const openAccount = async () => {
    if (!account) { setAuthOpen(true); return }
    setPage('Личный кабинет')
    setAccountError('')
    setAccountLoading(true)
    try { await Promise.all([loadFavorites(), loadSavedSearches()]) } catch { setAccountError('Не удалось загрузить данные личного кабинета') }
    finally { setAccountLoading(false) }
  }

  const logout = async () => {
    await fetch(`${API_BASE}/api/v1/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => undefined)
    setAccount(null); setFavoriteIds([]); setFavoriteItems([]); setPage('Обзор')
    setSavedSearches([])
  }

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_BASE}/api/v1/health`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('API unavailable'); return response.json() })
      .then(() => setApiState('online'))
      .catch(() => { if (!controller.signal.aborted) setApiState('offline') })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (page !== 'Обзор') return
    const controller = new AbortController()
    const params = new URLSearchParams()
    if (region) params.append('region', region)
    if (dateFrom) params.set('date_from', dateFrom)
    if (dateTo) params.set('date_to', dateTo)
    fetch(`${API_BASE}/api/v1/overview${params.size ? `?${params}` : ''}`, { signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error('Не удалось загрузить обзор. Проверьте подключение к БД.'); return response.json() as Promise<Overview> })
      .then((data) => { setOverview(data); setOverviewError('') })
      .catch((error: Error) => { if (!controller.signal.aborted) setOverviewError(error.message) })
    return () => controller.abort()
  }, [page, region, dateFrom, dateTo])

  useEffect(() => {
    if (page !== 'Каталог вакансий') return
    const controller = new AbortController()
    fetch(`${API_BASE}/api/v1/vacancies/facets`, { signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error('Не удалось загрузить фильтры каталога'); return response.json() as Promise<Facets> })
      .then(setFacets)
      .catch((error: Error) => { if (!controller.signal.aborted) setCatalogError(error.message) })
    return () => controller.abort()
  }, [page])

  useEffect(() => {
    if (page !== 'Каталог вакансий') return
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(pageNumber), page_size: '25', sort })
    if (query.trim()) params.set('q', query.trim())
    if (region) params.set('region', region)
    if (dateFrom) params.set('date_from', dateFrom)
    if (dateTo) params.set('date_to', dateTo)
    if (experience) params.set('experience', experience)
    if (employment) params.set('employment', employment)
    if (schedule) params.set('schedule', schedule)
    if (skill) params.append('skills', skill)
    if (salaryMin) params.set('salary_min_rub', salaryMin)
    if (salaryMax) params.set('salary_max_rub', salaryMax)
    if (salaryOnly) params.set('salary_only', 'true')
    setLoadingCatalog(true)
    fetch(`${API_BASE}/api/v1/vacancies?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => { if (!response.ok) { const body = await response.json().catch(() => null); throw new Error(body?.detail?.message ?? body?.detail ?? 'Не удалось загрузить вакансии') }; return response.json() as Promise<CatalogResponse> })
      .then((data) => { setCatalog(data); setCatalogError('') })
      .catch((error: Error) => { if (!controller.signal.aborted) setCatalogError(String(error.message)) })
      .finally(() => { if (!controller.signal.aborted) setLoadingCatalog(false) })
    return () => controller.abort()
  }, [page, pageNumber, query, region, dateFrom, dateTo, experience, employment, schedule, skill, salaryMin, salaryMax, salaryOnly, sort])

  const pageCount = useMemo(() => Math.max(1, Math.ceil((catalog?.total ?? 0) / 25)), [catalog?.total])

  const applySearch = (event: FormEvent) => {
    event.preventDefault()
    setPageNumber(1)
  }

  const saveCurrentSearch = async () => {
    if (!account) { setAuthOpen(true); return }
    setAccountError('')
    const name = query.trim() || [region, experience, skill].filter(Boolean).join(' · ') || 'Поиск по вакансиям'
    try {
      const response = await fetch(`${API_BASE}/api/v1/me/saved-searches`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, search_text: query.trim(), region, date_from: dateFrom, date_to: dateTo,
          experience, employment, schedule, skill, salary_min_rub: salaryMin ? Number(salaryMin) : null,
          salary_max_rub: salaryMax ? Number(salaryMax) : null, salary_only: salaryOnly, sort }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body?.detail ?? 'Не удалось сохранить поиск')
      await loadSavedSearches()
      setActionNotice('Поиск сохранён в личном кабинете.')
    } catch (reason) { setAccountError(reason instanceof Error ? reason.message : 'Не удалось сохранить поиск') }
  }

  const applySavedSearch = (item: SavedSearch) => {
    setQuery(item.search_text); setRegion(item.region); setDateFrom(item.date_from); setDateTo(item.date_to)
    setExperience(item.experience); setEmployment(item.employment); setSchedule(item.schedule); setSkill(item.skill)
    setSalaryMin(item.salary_min_rub === null ? '' : String(item.salary_min_rub))
    setSalaryMax(item.salary_max_rub === null ? '' : String(item.salary_max_rub))
    setSalaryOnly(item.salary_only); setSort(item.sort); setPageNumber(1); setPage('Каталог вакансий')
    setActionNotice('Сохранённые условия поиска применены.')
  }

  const removeSavedSearch = async (searchId: number) => {
    const response = await fetch(`${API_BASE}/api/v1/me/saved-searches/${searchId}`, { method: 'DELETE', credentials: 'include' })
    if (!response.ok) { setAccountError('Не удалось удалить сохранённый поиск'); return }
    setSavedSearches((items) => items.filter((item) => item.id !== searchId))
    setActionNotice('Сохранённый поиск удалён.')
  }

  const resetFilters = () => {
    setRegion(''); setDateFrom(''); setDateTo(''); setQuery(''); setExperience(''); setEmployment('')
    setSchedule(''); setSkill(''); setSalaryMin(''); setSalaryMax(''); setSalaryOnly(false); setSort('published_desc'); setPageNumber(1)
  }

  const sharedFilters: SharedFilters = { region, dateFrom, dateTo }
  const showGlobalFilters = !['Качество данных', 'Личный кабинет'].includes(page)

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top"><span className="brand-mark">hh</span><span>рынок<span className="brand-muted">.аналитика</span></span></a>
        <div className="nav-caption">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav>{navigation.map(({ label, icon: Icon }) => <button className={page === label ? 'nav-item active' : 'nav-item'} key={label} onClick={() => setPage(label)} onMouseEnter={preloadAnalytics} onFocus={preloadAnalytics}><Icon size={17}/><span>{label}</span></button>)}</nav>
        <div className="sidebar-bottom"><span className="status-dot"/><span>Учебный аналитический проект</span></div>
      </aside>

      <main className="main-content" id="top">
        <header className="topbar"><span>АНАЛИТИКА РЫНКА ТРУДА</span><div className="topbar-actions"><div className="api-status"><i className={apiState === 'online' ? 'dot online' : 'dot'}/>{apiState === 'checking' ? 'Проверяем API' : apiState === 'online' ? 'API доступен' : 'API не подключён'}</div><button className="account-button" onClick={() => void openAccount()}><UserRound size={15}/>{account ? (account.display_name || 'Личный кабинет') : 'Войти'}</button></div></header>

        {showGlobalFilters && <section className="global-filterbar" aria-label="Общие фильтры аналитики">
          <div className="global-filter-title"><strong>Фильтры данных</strong><span>Действуют в каталоге и аналитике</span></div>
          <label>Регион<select value={region} onChange={(event) => { setRegion(event.target.value); setPageNumber(1) }}><option value="">Все регионы</option>{filterOptions.regions.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>С даты<input type="date" value={dateFrom} min={filterOptions.date_min ?? undefined} max={dateTo || filterOptions.date_max || undefined} onChange={(event) => { setDateFrom(event.target.value); if (event.target.value && dateTo && event.target.value > dateTo) setDateTo('') }}/></label>
          <label>По дату<input type="date" value={dateTo} min={dateFrom || filterOptions.date_min || undefined} max={filterOptions.date_max ?? undefined} onChange={(event) => { setDateTo(event.target.value); if (event.target.value && dateFrom && event.target.value < dateFrom) setDateFrom('') }}/></label>
          <button className="filter-reset" disabled={!region && !dateFrom && !dateTo} onClick={() => { setRegion(''); setDateFrom(''); setDateTo('') }}>Сбросить</button>
          {filterOptions.last_updated && <small className="data-freshness">Данные обновлены {new Date(filterOptions.last_updated).toLocaleString('ru-RU')}</small>}
        </section>}
        {actionNotice && <p className="success-note" role="status">{actionNotice}</p>}

        {page === 'Обзор' && <>
          <section className="hero">
            <div className="hero-copy"><span className="eyebrow"><span className="eyebrow-dot"/> ДАННЫЕ ИССЛЕДОВАНИЯ</span><h1>Понимай рынок.<br/><em>Выбирай будущее.</em></h1><p>Исследуйте спрос на специалистов, сравнивайте зарплаты и находите навыки, которые востребованы работодателями.</p><button className="primary-button" onClick={() => setPage('Каталог вакансий')}>Открыть каталог <ArrowUpRight size={17}/></button></div>
            <div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="art-card"><span className="art-label">РЫНОК ВАКАНСИЙ</span><strong>Возможности<br/>начинаются<br/><b>с данных.</b></strong><div className="art-bars"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><span className="art-foot">HH.RU · DATA INSIGHTS</span></div><div className="floating-chip"><Sparkles size={16}/> Аналитика навыков</div></div>
          </section>
          <section className="section-heading"><div><span className="eyebrow">ОБЗОР РЫНКА</span><h2>Ключевые показатели</h2><p>Показатели загружаются из базы данных проекта.</p></div><div className="section-count">LIVE DATA</div></section>
          {overviewError && <p className="error-panel">{overviewError}</p>}
          <section className="kpi-grid">
            <article className="kpi-card"><span>ВАКАНСИЙ В ВЫБОРКЕ</span><strong>{overview ? overview.sample.vacancies.toLocaleString('ru-RU') : '—'}</strong></article>
            <article className="kpi-card"><span>РАБОТОДАТЕЛЕЙ</span><strong>{overview ? overview.sample.employers.toLocaleString('ru-RU') : '—'}</strong></article>
            <article className="kpi-card"><span>МЕДИАННАЯ ЗАРПЛАТА</span><strong>{overview ? money(overview.salary.median, overview.salary.currency) : '—'}</strong><small>{overview?.salary.comparable_count ?? 0} сопоставимых вакансий</small></article>
            <article className="kpi-card"><span>ПОПУЛЯРНЫЙ НАВЫК</span><strong className="kpi-skill">{overview?.top_skill.name ?? '—'}</strong><small>{overview?.top_skill.vacancies ?? 0} вакансий</small></article>
          </section>
          {overview && <p className="overview-data-note">Зарплата указана в {overview.salary_disclosure.share === null ? '—' : `${(overview.salary_disclosure.share * 100).toFixed(1).replace('.', ',')}%`} вакансий. Для медианы использовано {overview.salary.comparable_count} сопоставимых объявлений. Последнее обновление базы: {filterOptions.last_updated ? new Date(filterOptions.last_updated).toLocaleString('ru-RU') : 'нет данных'}.</p>}
        </>}

        {page === 'Каталог вакансий' && <section className="catalog-page">
          <div className="section-heading catalog-heading"><div><span className="eyebrow">БАЗА ВАКАНСИЙ</span><h2>Каталог вакансий</h2><p>Поиск по реальным записям в базе проекта.</p></div><div className="section-count">{catalog?.total ?? 0} НАЙДЕНО</div></div>
          <form className="catalog-filters" onSubmit={applySearch}>
            <label className="search-field"><Search size={18}/><input value={query} onChange={(event) => { setQuery(event.target.value); setPageNumber(1) }} placeholder="Должность или ключевые слова"/></label>
            <select value={experience} onChange={(event) => { setExperience(event.target.value); setPageNumber(1) }}><option value="">Любой опыт</option>{facets.experience.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={employment} onChange={(event) => { setEmployment(event.target.value); setPageNumber(1) }}><option value="">Любая занятость</option>{facets.employment.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={schedule} onChange={(event) => { setSchedule(event.target.value); setPageNumber(1) }}><option value="">Любой формат работы</option>{facets.schedules.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={skill} onChange={(event) => { setSkill(event.target.value); setPageNumber(1) }}><option value="">Любой навык</option>{facets.skills.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={sort} onChange={(event) => { setSort(event.target.value); setPageNumber(1) }}><option value="published_desc">Сначала новые</option><option value="published_asc">Сначала старые</option><option value="salary_desc">Сначала высокая зарплата</option><option value="salary_asc">Сначала низкая зарплата</option><option value="title_asc">По названию</option></select>
            <label className="salary-filter">Зарплата от, ₽<input type="number" min="0" step="5000" value={salaryMin} onChange={(event) => { setSalaryMin(event.target.value); setPageNumber(1) }} placeholder="Не важно"/></label>
            <label className="salary-filter">Зарплата до, ₽<input type="number" min="0" step="5000" value={salaryMax} onChange={(event) => { setSalaryMax(event.target.value); setPageNumber(1) }} placeholder="Не важно"/></label>
            <label className="salary-only-filter"><input type="checkbox" checked={salaryOnly} onChange={(event) => { setSalaryOnly(event.target.checked); setPageNumber(1) }}/> Только с указанной зарплатой</label>
            <button className="primary-button filter-submit" type="submit">Найти вакансии <Search size={16}/></button>
            <button className="outline-button filter-reset-catalog" type="button" onClick={resetFilters}>Сбросить все фильтры</button>
            <button className="outline-button save-search-button" type="button" onClick={() => void saveCurrentSearch()}>{account ? 'Сохранить поиск' : 'Войдите, чтобы сохранить поиск'}</button>
          </form>
          {catalogError && <p className="error-panel">{catalogError}</p>}
          {accountError && <p className="error-panel">{accountError}</p>}
          {loadingCatalog && <p className="loading-note">Загружаем вакансии…</p>}
          <div className="catalog-results">{catalog?.items.map((item) => <article className="vacancy-card" key={item.id}>
            <div className="vacancy-main"><div className="vacancy-meta"><span>{item.region_name ?? 'Регион не указан'}</span><span>{item.experience ?? 'Опыт не указан'}</span></div><h3>{item.title}</h3><p className="vacancy-employer">{item.employer_name ?? 'Работодатель не указан'}{item.employment ? ` · ${item.employment}` : ''}</p>
              <div className="skill-tags">{item.skills.slice(0, 6).map((name) => <span key={name}>{name}</span>)}</div></div>
            <div className="vacancy-side"><strong>{item.salary.from !== null || item.salary.to !== null ? `${money(item.salary.from, item.salary.currency)} — ${money(item.salary.to, item.salary.currency)}` : 'Зарплата не указана'}</strong>{item.published_at && <small>{new Date(item.published_at).toLocaleDateString('ru-RU')}</small>}<button className={favoriteIds.includes(item.id) ? 'favorite-button is-favorite' : 'favorite-button'} onClick={() => void toggleFavorite(item.id)} aria-label={favoriteIds.includes(item.id) ? 'Убрать из избранного' : 'Добавить в избранное'}><Heart size={15} fill={favoriteIds.includes(item.id) ? 'currentColor' : 'none'}/>{favoriteIds.includes(item.id) ? 'В избранном' : 'В избранное'}</button>{item.url && <a href={item.url} target="_blank" rel="noreferrer">Открыть на hh.ru <ArrowUpRight size={14}/></a>}</div>
          </article>)}</div>
          {catalog && !loadingCatalog && catalog.items.length === 0 && <p className="empty-panel">По заданным условиям вакансии не найдены.</p>}
          <div className="pagination"><span>Страница {pageNumber} из {pageCount}</span><div><button disabled={pageNumber <= 1} onClick={() => setPageNumber((n) => n - 1)}>Назад</button><button disabled={pageNumber >= pageCount} onClick={() => setPageNumber((n) => n + 1)}>Дальше</button></div></div>
        </section>}

        <Suspense fallback={<section className="analytics-page"><p className="loading-note page-loading">Открываем аналитический раздел…</p></section>}>
          {page === 'Зарплаты' && <SalaryPage filters={sharedFilters}/>}
          {page === 'Навыки' && <SkillsPage filters={sharedFilters}/>}
          {page === 'География' && <GeographyPage filters={sharedFilters}/>}
          {page === 'Кластеры регионов' && <RegionClustersPage filters={sharedFilters}/>}
          {page === 'Прогноз' && <ForecastPage filters={sharedFilters}/>}
          {page === 'Что выучить' && <LearningPage filters={sharedFilters} onSearchSkill={(value) => { setSkill(value); setQuery(''); setPageNumber(1); setPage('Каталог вакансий') }}/>}
          {page === 'Качество данных' && <QualityPage/>}
        </Suspense>
        {page === 'Личный кабинет' && account && <section className="account-page"><header className="section-heading account-heading"><div><span className="eyebrow">ВАШ ПРОФИЛЬ</span><h2>{account.display_name || 'Личный кабинет'}</h2><p>{account.email}</p></div><button className="outline-button" onClick={() => void logout()}><LogOut size={15}/> Выйти</button></header>{accountError && <p className="error-panel">{accountError}</p>}{actionNotice && <p className="success-note" role="status">{actionNotice}</p>}<section className="saved-searches"><div className="account-section-title"><div><h3>Сохранённые поиски</h3><p>Быстро возвращайтесь к интересующим условиям поиска.</p></div><span>{savedSearches.length} из 20</span></div>{savedSearches.length ? <div className="saved-search-list">{savedSearches.map((item) => <article className="saved-search-card" key={item.id}><div><strong>{item.name}</strong><small>{[item.region, item.search_text, item.skill && `Навык: ${item.skill}`].filter(Boolean).join(' · ') || 'Все вакансии'}{item.salary_only ? ' · Только с зарплатой' : ''}</small></div><button className="outline-button" onClick={() => applySavedSearch(item)}>Открыть</button><button className="remove-favorite" onClick={() => void removeSavedSearch(item.id)}>Удалить</button></article>)}</div> : <p className="empty-panel">Сохраните условия в каталоге, чтобы открыть такой поиск позже.</p>}</section><div className="account-section-title"><div><h3>Мои вакансии</h3><p>Сохраняйте интересные объявления и отмечайте этап отклика.</p></div><span>{favoriteItems.length} в избранном</span></div>{accountLoading ? <p className="loading-note">Загружаем избранное…</p> : favoriteItems.length === 0 ? <p className="empty-panel">Пока нет сохранённых вакансий. Добавьте интересные объявления в избранное из каталога.</p> : <div className="catalog-results">{favoriteItems.map((item) => <article className="vacancy-card favorite-card" key={item.id}><div className="vacancy-main"><div className="vacancy-meta"><span>{item.region_name ?? 'Регион не указан'}</span><span>{item.experience ?? 'Опыт не указан'}</span></div><h3>{item.title}</h3><p className="vacancy-employer">{item.employer_name ?? 'Работодатель не указан'}{item.employment ? ` · ${item.employment}` : ''}</p><div className="skill-tags">{item.skills.slice(0, 6).map((name) => <span key={name}>{name}</span>)}</div><label className="note-field">Моя заметка<textarea defaultValue={item.note ?? ''} maxLength={1000} placeholder="Например: откликнуться до пятницы" onBlur={(event) => void updateFavorite(item, item.status, event.currentTarget.value)}/></label></div><div className="vacancy-side"><label className="status-select-label">Статус отклика<select value={item.status} onChange={(event) => void updateFavorite(item, event.target.value as FavoriteVacancy['status'], item.note ?? '')}><option value="saved">Сохранено</option><option value="planned">Планирую отклик</option><option value="applied">Откликнулся</option><option value="interview">Собеседование</option><option value="offer">Получил оффер</option><option value="rejected">Отказ</option></select></label>{item.url && <a href={item.url} target="_blank" rel="noreferrer">Открыть на hh.ru <ArrowUpRight size={14}/></a>}<button className="remove-favorite" onClick={() => void toggleFavorite(item.id)}>Убрать из избранного</button></div></article>)}</div>}</section>}
        {page === 'Личный кабинет' && !account && <section className="account-page"><p className="empty-panel">Войдите, чтобы открыть личный кабинет.</p><button className="primary-button" onClick={() => setAuthOpen(true)}>Войти</button></section>}
        {!['Обзор', 'Каталог вакансий', 'Зарплаты', 'Навыки', 'География', 'Прогноз', 'Что выучить', 'Качество данных', 'Личный кабинет'].includes(page) && <section className="coming-soon"><span className="eyebrow">СЛЕДУЮЩИЙ ЭТАП</span><h2>{page}</h2><p>Этот раздел подключается к серверным данным. Пока можно исследовать реальные вакансии и базовые аналитические показатели.</p><button className="primary-button" onClick={() => setPage('Каталог вакансий')}>Перейти к вакансиям <ArrowUpRight size={17}/></button></section>}
        <footer className="footer"><span>HHRU MARKET INTELLIGENCE</span><span>Данные → Аналитика → Решения</span></footer>
      </main>
    {authOpen && <AuthDialog apiBase={API_BASE} onClose={() => setAuthOpen(false)} onAuthenticated={(user) => { setAccount(user); setAuthOpen(false); void loadFavorites().catch(() => undefined) }}/>}
    </div>
  )
}

function AuthDialog({ apiBase, onClose, onAuthenticated }: { apiBase: string; onClose: () => void; onAuthenticated: (user: Account) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setBusy(true)
    try {
      const response = await fetch(`${apiBase}/api/v1/auth/${mode === 'register' ? 'register' : 'login'}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ...(mode === 'register' ? { display_name: displayName } : {}) }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body?.detail ?? 'Не удалось выполнить вход')
      onAuthenticated(body as Account)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Сервис временно недоступен')
    } finally { setBusy(false) }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="icon-button modal-close" aria-label="Закрыть" onClick={onClose}><X size={18}/></button><span className="eyebrow">ЛИЧНЫЙ КАБИНЕТ</span><h2 id="auth-title">{mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</h2><p>{mode === 'login' ? 'Войдите, чтобы открыть избранное и отклики.' : 'Сохраняйте вакансии и ведите список откликов.'}</p><form onSubmit={(event) => void submit(event)}>{mode === 'register' && <label>Как к вам обращаться<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} autoComplete="name" placeholder="Имя"/></label>}<label>Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} autoComplete="email" placeholder="name@example.com"/></label><label>Пароль<input type="password" required minLength={mode === 'register' ? 10 : 1} maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} placeholder={mode === 'register' ? 'Не менее 10 символов' : 'Ваш пароль'}/></label>{error && <p className="error-panel">{error}</p>}<button className="primary-button auth-submit" disabled={busy}>{busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}</button></form><button className="auth-switch" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>{mode === 'login' ? 'Нет аккаунта? Создать' : 'Уже зарегистрированы? Войти'}</button></section></div>
}

export default App
