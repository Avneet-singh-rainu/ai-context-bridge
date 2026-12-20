import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { DEFAULT_VIEW, type ViewId } from './navigation';

interface ViewNavigationValue {
  activeView: ViewId;
  setActiveView: (view: ViewId) => void;
}

const ViewNavigationContext = createContext<ViewNavigationValue | null>(null);

/** Which app view is showing (Browser, Screenshots, or Context). */
export function ViewNavigationProvider({ children }: { children: ReactNode }) {
  const [activeView, setActiveView] = useState<ViewId>(DEFAULT_VIEW);
  const value = useMemo(() => ({ activeView, setActiveView }), [activeView]);
  return <ViewNavigationContext.Provider value={value}>{children}</ViewNavigationContext.Provider>;
}

export function useViewNavigation(): ViewNavigationValue {
  const value = useContext(ViewNavigationContext);
  if (!value) throw new Error('useViewNavigation needs ViewNavigationProvider');
  return value;
}
