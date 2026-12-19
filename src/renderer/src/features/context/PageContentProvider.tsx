import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { PAGE_LIMITS, type PageExtract } from '../../../../shared/page-content';
import { type PageState, pageReducer } from './page-store';

export type AddPageResult = { ok: true; id: string } | { ok: false; error: string };

interface PageContentContextValue {
  pages: PageState;
  /** Adds an extracted page; returns its id or an error when the page limit is reached. */
  addPage: (extract: PageExtract) => AddPageResult;
  removePage: (id: string) => void;
  editPage: (id: string, field: 'markdown' | 'selection', text: string) => void;
  restorePage: (id: string) => void;
  /** Removes every extracted page. */
  clearPages: () => void;
}

const PageContentContext = createContext<PageContentContextValue | null>(null);

let pageCounter = 0;

/** Holds extracted browser pages above the workspaces, so they survive switching views. */
export function PageContentProvider({ children }: { children: ReactNode }) {
  const [pages, dispatch] = useReducer(pageReducer, []);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const addPage = useCallback((extract: PageExtract): AddPageResult => {
    if (pagesRef.current.length >= PAGE_LIMITS.maxPages) {
      return {
        ok: false,
        error: `The limit of ${PAGE_LIMITS.maxPages} pages is reached. Remove one in Context first.`,
      };
    }
    pageCounter += 1;
    const id = `page-${pageCounter}`;
    dispatch({ type: 'add', id, extract });
    return { ok: true, id };
  }, []);
  const removePage = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const editPage = useCallback(
    (id: string, field: 'markdown' | 'selection', text: string) =>
      dispatch({ type: 'edit', id, field, text }),
    [],
  );
  const restorePage = useCallback((id: string) => dispatch({ type: 'restore', id }), []);
  const clearPages = useCallback(() => dispatch({ type: 'clear' }), []);

  const value = useMemo(
    () => ({ pages, addPage, removePage, editPage, restorePage, clearPages }),
    [pages, addPage, removePage, editPage, restorePage, clearPages],
  );
  return <PageContentContext.Provider value={value}>{children}</PageContentContext.Provider>;
}

export function usePageContent(): PageContentContextValue {
  const value = useContext(PageContentContext);
  if (!value) throw new Error('usePageContent must be used inside PageContentProvider');
  return value;
}
