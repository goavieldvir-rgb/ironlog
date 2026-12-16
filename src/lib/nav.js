import { LayoutDashboard, ListChecks, History, Library, BarChart3, Scale, FileText, Users, Apple, Home } from 'lucide-react'

// The app's destinations, shared by the computer header, the phone tab bar and
// the You page, so roles and settings are decided in one place.
const links = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true },
  { to: '/routines', labelKey: 'nav.routines', icon: ListChecks },
  { to: '/exercises', labelKey: 'nav.exercises', icon: Library },
  { to: '/history', labelKey: 'nav.history', icon: History },
  { to: '/stats', labelKey: 'nav.stats', icon: BarChart3 },
  { to: '/weight', labelKey: 'nav.weight', icon: Scale },
  { to: '/summary', labelKey: 'nav.summary', icon: FileText },
]

export function buildNavLinks({ isAdmin, nutritionAllowed }) {
  return [
    ...links,
    ...(isAdmin ? [{ to: '/people', labelKey: 'nav.people', icon: Users }] : []),
    ...(nutritionAllowed ? [{ to: '/nutrition', labelKey: 'nav.nutrition', icon: Apple }] : []),
  ]
}

// The four daily destinations. The fifth tab (You) is added by the tab bar.
// Nutrition takes the second slot only for people whose coach turned it on;
// a coach's daily work is their people, so it takes the second slot instead.
export function buildTabs({ isAdmin, nutritionAllowed }) {
  return [
    { to: '/', labelKey: 'nav.today', icon: Home, end: true },
    isAdmin
      ? { to: '/people', labelKey: 'nav.people', icon: Users }
      : nutritionAllowed
      ? { to: '/nutrition', labelKey: 'nav.nutritionTab', icon: Apple }
      : { to: '/routines', labelKey: 'nav.routines', icon: ListChecks },
    { to: '/history', labelKey: 'nav.history', icon: History },
    { to: '/stats', labelKey: 'nav.progress', icon: BarChart3 },
  ]
}

// What the You page lists under "Training": the destinations that are not tabs.
export function youTrainingLinks(auth) {
  const tabPaths = new Set(buildTabs(auth).map((tab) => tab.to))
  return buildNavLinks(auth).filter((l) => !tabPaths.has(l.to))
}

// Pages reached only from You. While on one, the You tab shows as selected so
// the bar never shows nothing selected. A prefix that is another tab's page
// (Routines for a trainee without Nutrition) is left to that tab.
const YOU_PREFIXES = ['/you', '/messages', '/weight', '/exercises', '/notifications', '/account', '/help', '/summary', '/routines', '/nutrition']

export function isYouPath(pathname, tabs) {
  const own = (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  if (tabs.some((tab) => tab.to !== '/' && own(tab.to))) return false
  return YOU_PREFIXES.some(own)
}
