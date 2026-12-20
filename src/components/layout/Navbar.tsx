import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { BrandLockup } from '../brand/BrandLockup'
import { LanguageToggle } from '../LanguageToggle'
import { useLanguage } from '../../i18n/LanguageContext'
import { useArea } from '../../state/AreaContext'
import { localizedName } from '../../i18n/localizedName'
import { districtBoundaries, subDistrictBoundaries } from '../../data/boundaries'
import { lookupName, usePositions } from '../../data/lookups'
import { useAuth, type AuthUser } from '../../state/AuthContext'
import { useParkSearch } from '../../data/searchHooks'
import { formatDisplayName } from '../../i18n/personName'
import { UserAvatar } from '../ui/UserAvatar'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex items-center whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-white/14 text-white font-semibold' : 'text-[#CFE3D6] hover:bg-white/8 hover:text-white'
  }`

type NavbarProps = {
  user: AuthUser
}

export function Navbar({ user }: NavbarProps) {
  const { t } = useLanguage()

  const navLinks = [
    { to: '/map', label: t.nav.map },
    { to: '/dashboard', label: t.nav.dashboard },
    { to: '/comparison', label: t.nav.compare },
    { to: '/dss', label: t.nav.dss },
    { to: '/reports', label: t.nav.reports },
  ]

  return (
    <header className="flex h-16 flex-none items-center gap-5 border-b border-green-900 bg-green-800 px-5">
      <BrandLockup className="flex-none" />

      {/* Brand, nav and the right-hand controls keep their size; only the search box shrinks (down to its minimum). */}
      <nav className="flex flex-none items-center gap-1">
        {navLinks.map((link) => (
          <NavLink key={link.to} to={link.to} className={navLinkClass}>
            {link.label}
          </NavLink>
        ))}
      </nav>

      <SearchBox />

      <div className="ml-auto flex flex-none items-center gap-3.5">
        <LanguageToggle variant="dark" />
        <UserMenu user={user} />
      </div>
    </header>
  )
}

function SearchBox() {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const { setLevel, setDistrictId, setSubDistrictId } = useArea()
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const parks = useParkSearch(query)
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    const matchesQuery = (name: string) => name.toLowerCase().includes(q)
    // Matches either language's name regardless of which one the UI is
    // currently showing, so switching languages never hides a result that
    // used to match.
    const matchesEitherName = (en: string, th: string) => matchesQuery(en) || matchesQuery(th)
    return {
      parks,
      districts: districtBoundaries.features
        .filter((feature) => matchesEitherName(feature.properties.name, feature.properties.name_th))
        .slice(0, 5),
      subDistricts: subDistrictBoundaries.features
        .filter((feature) => matchesEitherName(feature.properties.name, feature.properties.name_th))
        .slice(0, 5),
    }
  }, [query, parks])

  const hasResults = !!results && (results.parks.length > 0 || results.districts.length > 0 || results.subDistricts.length > 0)

  function goToDistrict(districtId: string) {
    setLevel('district')
    setDistrictId(districtId)
    navigate('/map')
    setQuery('')
    setIsOpen(false)
  }

  function goToSubDistrict(subDistrictId: string) {
    setLevel('sub-district')
    setSubDistrictId(subDistrictId)
    navigate('/map')
    setQuery('')
    setIsOpen(false)
  }

  return (
    <div ref={containerRef} className="relative min-w-[140px] max-w-[420px] flex-1">
      <svg
        className="pointer-events-none absolute left-2.5 top-2.5 text-[#A9C4B4]"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      >
        <circle cx="11" cy="11" r="7" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
      <input
        type="text"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setIsOpen(true)
        }}
        onFocus={() => setIsOpen(true)}
        placeholder={t.search.placeholder}
        className="h-9 w-full rounded-lg border border-white/14 bg-white/8 pl-9 pr-3 text-[13.5px] text-white placeholder-[#A9C4B4] outline-none focus:border-white/30"
      />

      {isOpen && results && (
        <div className="absolute left-0 top-[calc(100%+8px)] z-20 max-h-[360px] w-full overflow-y-auto rounded-lg border border-line bg-white py-1.5 shadow-card-lg">
          {!hasResults && <p className="px-3.5 py-2.5 text-[13px] text-slate">{t.search.noResults}</p>}

          {results.parks.length > 0 && (
            <SearchGroup title={t.search.groupParks}>
              {results.parks.map((space) => (
                <button
                  key={space.id}
                  type="button"
                  onClick={() => goToDistrict(space.districtId)}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-ink hover:bg-green-50"
                >
                  <span className="text-slate">{localizedName(space.name, space.name_th, language)}</span>
                  <span className="ml-auto text-[11px] text-mist">{t.map.opsTypes[space.type]}</span>
                </button>
              ))}
            </SearchGroup>
          )}

          {results.districts.length > 0 && (
            <SearchGroup title={t.search.groupDistricts}>
              {results.districts.map((feature) => (
                <button
                  key={feature.properties.id}
                  type="button"
                  onClick={() => goToDistrict(feature.properties.id)}
                  className="flex w-full items-center px-3.5 py-2 text-left text-[13px] font-medium text-ink hover:bg-green-50"
                >
                  {localizedName(feature.properties.name, feature.properties.name_th, language)}
                </button>
              ))}
            </SearchGroup>
          )}

          {results.subDistricts.length > 0 && (
            <SearchGroup title={t.search.groupSubDistricts}>
              {results.subDistricts.map((feature) => (
                <button
                  key={feature.properties.id}
                  type="button"
                  onClick={() => goToSubDistrict(feature.properties.id)}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium text-ink hover:bg-green-50"
                >
                  {localizedName(feature.properties.name, feature.properties.name_th, language)}
                  <span className="ml-auto text-[11px] font-normal text-mist">
                    {(() => {
                      const parent = districtBoundaries.features.find((d) => d.properties.id === feature.properties.district_id)
                      return parent && localizedName(parent.properties.name, parent.properties.name_th, language)
                    })()}
                  </span>
                </button>
              ))}
            </SearchGroup>
          )}
        </div>
      )}
    </div>
  )
}

function SearchGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-line py-1 first:border-t-0">
      <div className="px-3.5 py-1 text-[10.5px] font-bold uppercase tracking-[.4px] text-mist">{title}</div>
      {children}
    </div>
  )
}

function UserMenu({ user }: { user: AuthUser }) {
  const { t, language } = useLanguage()
  const { logout } = useAuth()
  const navigate = useNavigate()
  const positions = usePositions()
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="flex items-center gap-2 border-none bg-transparent text-white"
      >
        <UserAvatar names={user} />
        <span className="text-left leading-tight">
          <span className="block text-[13px] font-medium">{formatDisplayName(user, language)}</span>
          <span className="block text-[10.5px] text-[#A9C4B4]">{lookupName(positions.status === 'ready' ? positions.data : undefined, user.position_id, language)}</span>
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#CFE3D6"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform ${isOpen ? 'rotate-180' : ''}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] w-48 rounded-lg border border-line bg-white py-1.5 shadow-card-lg"
        >
          <Link
            to="/account"
            role="menuitem"
            onClick={() => setIsOpen(false)}
            className="block px-3.5 py-2 text-[13px] font-medium text-ink hover:bg-green-50"
          >
            {t.user.accountSettings}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setIsOpen(false)
              // The cookie is cleared server-side; the local state drops even if the request fails.
              logout()
                .catch((error: unknown) => console.error('[auth] logout', error))
                .finally(() => navigate('/login', { replace: true }))
            }}
            className="block w-full border-none bg-transparent px-3.5 py-2 text-left text-[13px] font-medium text-ink hover:bg-green-50"
          >
            {t.user.signOut}
          </button>
        </div>
      )}
    </div>
  )
}
