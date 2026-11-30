import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { SalaryPage, SkillsPage, GeographyPage, ForecastPage, LearningPage, QualityPage } from './AnalyticsPages'
import {
  Activity, ArrowUpRight, BriefcaseBusiness, ChartNoAxesCombined,
  Database, GraduationCap, Heart, LogOut, MapPinned, MessageCircle, Search, Send, Sparkles, UserRound, Wallet, X,
} from 'lucide-react'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '')

type ApiState = 'checking' | 'online' | 'offline'
type Page = 'Обзор' | 'Каталог вакансий' | 'Зарплаты' | 'Навыки' | 'География' | 'Что выучить' | 'Прогноз' | 'Качество данных' | 'Личный кабинет'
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
type Facets = { experience: string[]; employment: string[]; skills: string[] }
type FilterOptions = { regions: string[]; roles: string[]; origins: string[]; date_min: string | null; date_max: string | null; total: number }

const navigation: { label: Page; icon: typeof ChartNoAxesCombined }[] = [
  { label: 'Обзор', icon: ChartNoAxesCombined },
  { label: 'Зарплаты', icon: Wallet },
  { label: 'Навыки', icon: Sparkles },
  { label: 'География', icon: MapPinned },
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
  const [facets, setFacets] = useState<Facets>({ experience: [], employment: [], skills: [] })
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({ regions: [], roles: [], origins: [], date_min: null, date_max: null, total: 0 })
  const [query, setQuery] = useState('')
  const [region, setRegion] = useState('')
  const [experience, setExperience] = useState('')
  const [employment, setEmployment] = useState('')
  const [skill, setSkill] = useState('')
  const [sort, setSort] = useState('published_desc')
  const [pageNumber, setPageNumber] = useState(1)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [favoriteIds, setFavoriteIds] = useState<number[]>([])
  const [favoriteItems, setFavoriteItems] = useState<FavoriteVacancy[]>([])
  const [accountError, setAccountError] = useState('')
  const [accountLoading, setAccountLoading] = useState(false)

  const loadFavorites = async () => {
    const response = await fetch(`${API_BASE}/api/v1/me/favorites`, { credentials: 'include' })
    if (!response.ok) throw new Error('Не удалось загрузить избранное')
    const data = await response.json() as { items: FavoriteVacancy[] }
    setFavoriteItems(data.items)
    setFavoriteIds(data.items.map((item) => item.id))
  }

  useEffect(() => {
    fetch(`${API_BASE}/api/v1/auth/me`, { credentials: 'include' })
      .then((response) => response.ok ? response.json() as Promise<Account> : null)
      .then((user) => { if (user) { setAccount(user); void loadFavorites().catch(() => undefined) } })
      .catch(() => undefined)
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
  }

  const openAccount = async () => {
    if (!account) { setAuthOpen(true); return }
    setPage('Личный кабинет')
    setAccountError('')
    setAccountLoading(true)
    try { await loadFavorites() } catch { setAccountError('Не удалось загрузить избранное') }
    finally { setAccountLoading(false) }
  }

  const logout = async () => {
    await fetch(`${API_BASE}/api/v1/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => undefined)
    setAccount(null); setFavoriteIds([]); setFavoriteItems([]); setPage('Обзор')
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
    fetch(`${API_BASE}/api/v1/overview`, { signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error('Не удалось загрузить обзор. Проверьте подключение к БД.'); return response.json() as Promise<Overview> })
      .then((data) => { setOverview(data); setOverviewError('') })
      .catch((error: Error) => { if (!controller.signal.aborted) setOverviewError(error.message) })
    return () => controller.abort()
  }, [page])

  useEffect(() => {
    if (page !== 'Каталог вакансий') return
    const controller = new AbortController()
    Promise.all([
      fetch(`${API_BASE}/api/v1/vacancies/facets`, { signal: controller.signal }),
      fetch(`${API_BASE}/api/v1/filters/options`, { signal: controller.signal }),
    ]).then(async ([facetResponse, optionResponse]) => {
      if (!facetResponse.ok || !optionResponse.ok) throw new Error('Не удалось загрузить справочники фильтров')
      const [facetData, optionData] = await Promise.all([facetResponse.json(), optionResponse.json()])
      setFacets(facetData)
      setFilterOptions(optionData)
    }).catch((error: Error) => { if (!controller.signal.aborted) setCatalogError(error.message) })
    return () => controller.abort()
  }, [page])

  useEffect(() => {
    if (page !== 'Каталог вакансий') return
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(pageNumber), page_size: '25', sort })
    if (query.trim()) params.set('q', query.trim())
    if (region) params.set('region', region)
    if (experience) params.set('experience', experience)
    if (employment) params.set('employment', employment)
    if (skill) params.append('skills', skill)
    setLoadingCatalog(true)
    fetch(`${API_BASE}/api/v1/vacancies?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => { if (!response.ok) { const body = await response.json().catch(() => null); throw new Error(body?.detail?.message ?? body?.detail ?? 'Не удалось загрузить вакансии') }; return response.json() as Promise<CatalogResponse> })
      .then((data) => { setCatalog(data); setCatalogError('') })
      .catch((error: Error) => { if (!controller.signal.aborted) setCatalogError(String(error.message)) })
      .finally(() => { if (!controller.signal.aborted) setLoadingCatalog(false) })
    return () => controller.abort()
  }, [page, pageNumber, query, region, experience, employment, skill, sort])

  const pageCount = useMemo(() => Math.max(1, Math.ceil((catalog?.total ?? 0) / 25)), [catalog?.total])

  const applySearch = (event: FormEvent) => {
    event.preventDefault()
    setPageNumber(1)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top"><span className="brand-mark">hh</span><span>рынок<span className="brand-muted">.аналитика</span></span></a>
        <div className="nav-caption">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav>{navigation.map(({ label, icon: Icon }) => <button className={page === label ? 'nav-item active' : 'nav-item'} key={label} onClick={() => setPage(label)}><Icon size={17}/><span>{label}</span></button>)}</nav>
        <div className="sidebar-bottom"><span className="status-dot"/><span>Учебный аналитический проект</span></div>
      </aside>

      <main className="main-content" id="top">
        <header className="topbar"><span>АНАЛИТИКА РЫНКА ТРУДА</span><div className="topbar-actions"><div className="api-status"><i className={apiState === 'online' ? 'dot online' : 'dot'}/>{apiState === 'checking' ? 'Проверяем API' : apiState === 'online' ? 'API доступен' : 'API не подключён'}</div><button className="account-button" onClick={() => void openAccount()}><UserRound size={15}/>{account ? (account.display_name || 'Личный кабинет') : 'Войти'}</button></div></header>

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
        </>}

        {page === 'Каталог вакансий' && <section className="catalog-page">
          <div className="section-heading catalog-heading"><div><span className="eyebrow">БАЗА ВАКАНСИЙ</span><h2>Каталог вакансий</h2><p>Поиск по реальным записям в базе проекта.</p></div><div className="section-count">{catalog?.total ?? 0} НАЙДЕНО</div></div>
          <form className="catalog-filters" onSubmit={applySearch}>
            <label className="search-field"><Search size={18}/><input value={query} onChange={(event) => { setQuery(event.target.value); setPageNumber(1) }} placeholder="Должность или ключевые слова"/></label>
            <select value={region} onChange={(event) => { setRegion(event.target.value); setPageNumber(1) }}><option value="">Все регионы</option>{filterOptions.regions.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={experience} onChange={(event) => { setExperience(event.target.value); setPageNumber(1) }}><option value="">Любой опыт</option>{facets.experience.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={employment} onChange={(event) => { setEmployment(event.target.value); setPageNumber(1) }}><option value="">Любая занятость</option>{facets.employment.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={skill} onChange={(event) => { setSkill(event.target.value); setPageNumber(1) }}><option value="">Любой навык</option>{facets.skills.map((item) => <option key={item}>{item}</option>)}</select>
            <select value={sort} onChange={(event) => { setSort(event.target.value); setPageNumber(1) }}><option value="published_desc">Сначала новые</option><option value="published_asc">Сначала старые</option><option value="salary_desc">Сначала высокая зарплата</option><option value="salary_asc">Сначала низкая зарплата</option><option value="title_asc">По названию</option></select>
            <button className="primary-button filter-submit" type="submit">Найти вакансии <Search size={16}/></button>
          </form>
          {catalogError && <p className="error-panel">{catalogError}</p>}
          {loadingCatalog && <p className="loading-note">Загружаем вакансии…</p>}
          <div className="catalog-results">{catalog?.items.map((item) => <article className="vacancy-card" key={item.id}>
            <div className="vacancy-main"><div className="vacancy-meta"><span>{item.region_name ?? 'Регион не указан'}</span><span>{item.experience ?? 'Опыт не указан'}</span></div><h3>{item.title}</h3><p className="vacancy-employer">{item.employer_name ?? 'Работодатель не указан'}{item.employment ? ` · ${item.employment}` : ''}</p>
              <div className="skill-tags">{item.skills.slice(0, 6).map((name) => <span key={name}>{name}</span>)}</div></div>
            <div className="vacancy-side"><strong>{item.salary.from !== null || item.salary.to !== null ? `${money(item.salary.from, item.salary.currency)} — ${money(item.salary.to, item.salary.currency)}` : 'Зарплата не указана'}</strong>{item.published_at && <small>{new Date(item.published_at).toLocaleDateString('ru-RU')}</small>}<button className={favoriteIds.includes(item.id) ? 'favorite-button is-favorite' : 'favorite-button'} onClick={() => void toggleFavorite(item.id)} aria-label={favoriteIds.includes(item.id) ? 'Убрать из избранного' : 'Добавить в избранное'}><Heart size={15} fill={favoriteIds.includes(item.id) ? 'currentColor' : 'none'}/>{favoriteIds.includes(item.id) ? 'В избранном' : 'В избранное'}</button>{item.url && <a href={item.url} target="_blank" rel="noreferrer">Открыть на hh.ru <ArrowUpRight size={14}/></a>}</div>
          </article>)}</div>
          {catalog && !loadingCatalog && catalog.items.length === 0 && <p className="empty-panel">По заданным условиям вакансии не найдены.</p>}
          <div className="pagination"><span>Страница {pageNumber} из {pageCount}</span><div><button disabled={pageNumber <= 1} onClick={() => setPageNumber((n) => n - 1)}>Назад</button><button disabled={pageNumber >= pageCount} onClick={() => setPageNumber((n) => n + 1)}>Дальше</button></div></div>
        </section>}

        {page === 'Зарплаты' && <SalaryPage region={region}/>}
        {page === 'Навыки' && <SkillsPage region={region}/>}
        {page === 'География' && <GeographyPage region={region}/>}
        {page === 'Прогноз' && <ForecastPage region={region}/>}
        {page === 'Что выучить' && <LearningPage region={region}/>}
        {page === 'Качество данных' && <QualityPage/>}
        {page === 'Личный кабинет' && account && <section className="account-page"><header className="section-heading account-heading"><div><span className="eyebrow">ВАШ ПРОФИЛЬ</span><h2>{account.display_name || 'Личный кабинет'}</h2><p>{account.email}</p></div><button className="outline-button" onClick={() => void logout()}><LogOut size={15}/> Выйти</button></header>{accountError && <p className="error-panel">{accountError}</p>}<div className="account-section-title"><div><h3>Мои вакансии</h3><p>Сохраняйте интересные объявления и отмечайте этап отклика.</p></div><span>{favoriteItems.length} в избранном</span></div>{accountLoading ? <p className="loading-note">Загружаем избранное…</p> : favoriteItems.length === 0 ? <p className="empty-panel">Пока нет сохранённых вакансий. Добавьте интересные объявления в избранное из каталога.</p> : <div className="catalog-results">{favoriteItems.map((item) => <article className="vacancy-card favorite-card" key={item.id}><div className="vacancy-main"><div className="vacancy-meta"><span>{item.region_name ?? 'Регион не указан'}</span><span>{item.experience ?? 'Опыт не указан'}</span></div><h3>{item.title}</h3><p className="vacancy-employer">{item.employer_name ?? 'Работодатель не указан'}{item.employment ? ` · ${item.employment}` : ''}</p><div className="skill-tags">{item.skills.slice(0, 6).map((name) => <span key={name}>{name}</span>)}</div><label className="note-field">Моя заметка<textarea defaultValue={item.note ?? ''} maxLength={1000} placeholder="Например: откликнуться до пятницы" onBlur={(event) => void updateFavorite(item, item.status, event.currentTarget.value)}/></label></div><div className="vacancy-side"><label className="status-select-label">Статус отклика<select value={item.status} onChange={(event) => void updateFavorite(item, event.target.value as FavoriteVacancy['status'], item.note ?? '')}><option value="saved">Сохранено</option><option value="planned">Планирую отклик</option><option value="applied">Откликнулся</option><option value="interview">Собеседование</option><option value="offer">Получил оффер</option><option value="rejected">Отказ</option></select></label>{item.url && <a href={item.url} target="_blank" rel="noreferrer">Открыть на hh.ru <ArrowUpRight size={14}/></a>}<button className="remove-favorite" onClick={() => void toggleFavorite(item.id)}>Убрать из избранного</button></div></article>)}</div>}</section>}
        {page === 'Личный кабинет' && !account && <section className="account-page"><p className="empty-panel">Войдите, чтобы открыть личный кабинет.</p><button className="primary-button" onClick={() => setAuthOpen(true)}>Войти</button></section>}
        {!['Обзор', 'Каталог вакансий', 'Зарплаты', 'Навыки', 'География', 'Прогноз', 'Что выучить', 'Качество данных', 'Личный кабинет'].includes(page) && <section className="coming-soon"><span className="eyebrow">СЛЕДУЮЩИЙ ЭТАП</span><h2>{page}</h2><p>Этот раздел подключается к серверным данным. Пока можно исследовать реальные вакансии и базовые аналитические показатели.</p><button className="primary-button" onClick={() => setPage('Каталог вакансий')}>Перейти к вакансиям <ArrowUpRight size={17}/></button></section>}
        <footer className="footer"><span>HHRU MARKET INTELLIGENCE</span><span>Данные → Аналитика → Решения</span></footer>
      </main>
    {authOpen && <AuthDialog apiBase={API_BASE} onClose={() => setAuthOpen(false)} onAuthenticated={(user) => { setAccount(user); setAuthOpen(false); void loadFavorites().catch(() => undefined) }}/>}
    <SupportWidget apiBase={API_BASE}/>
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

function SupportWidget({ apiBase }: { apiBase: string }) {
  type ChatLine = { role: 'user' | 'assistant'; content: string }
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatLine[]>([{ role: 'assistant', content: 'Здравствуйте! Я помогу разобраться с каталогом вакансий, фильтрами и аналитикой сайта.' }])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault()
    const question = message.trim()
    if (!question || busy) return
    const prior = messages.slice(1).slice(-8)
    setMessages((items) => [...items, { role: 'user', content: question }])
    setMessage(''); setBusy(true)
    try {
      const response = await fetch(`${apiBase}/api/v1/support/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
        body: JSON.stringify({ message: question, history: prior }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body?.detail ?? 'Поддержка временно недоступна')
      setMessages((items) => [...items, { role: 'assistant', content: String(body.answer) }])
    } catch (reason) {
      setMessages((items) => [...items, { role: 'assistant', content: reason instanceof Error ? reason.message : 'Не удалось отправить вопрос' }])
    } finally { setBusy(false) }
  }

  return <><button className="support-launcher" aria-label={open ? 'Закрыть поддержку' : 'Открыть ИИ-поддержку'} onClick={() => setOpen((value) => !value)}>{open ? <X size={21}/> : <MessageCircle size={21}/>}</button>{open && <section className="support-panel" aria-label="ИИ-поддержка"><header><div><strong>Поддержка сайта</strong><small>Ответы про каталог и аналитику</small></div><button className="icon-button" aria-label="Закрыть поддержку" onClick={() => setOpen(false)}><X size={17}/></button></header><div className="support-messages" aria-live="polite">{messages.map((item, index) => <p key={`${index}-${item.role}`} className={`chat-bubble ${item.role}`}>{item.content}</p>)}{busy && <p className="chat-bubble assistant">Печатает…</p>}</div><p className="support-privacy">Сообщение отправляется ИИ-провайдеру для подготовки ответа.</p><form onSubmit={(event) => void sendMessage(event)}><textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1200} rows={2} placeholder="Напишите вопрос…" aria-label="Ваш вопрос"/><button aria-label="Отправить вопрос" disabled={busy || !message.trim()}><Send size={16}/></button></form></section>}</>
}

export default App
