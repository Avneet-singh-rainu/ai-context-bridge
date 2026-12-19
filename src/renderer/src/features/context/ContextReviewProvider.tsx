import { createContext, type ReactNode, useContext, useMemo, useReducer } from 'react';
import { type ExportMode, INITIAL_REVIEW, type ReviewState, reviewReducer } from './review-store';

interface ContextReviewValue {
  review: ReviewState;
  setIncluded: (ids: readonly string[], included: boolean) => void;
  setMode: (mode: ExportMode) => void;
  setHideEmails: (hide: boolean) => void;
  startEdit: (generated: string) => void;
  editPackage: (text: string) => void;
  discardEdit: () => void;
}

const ContextReviewContext = createContext<ContextReviewValue | null>(null);

/** Review state above the workspaces, so left-out items and edits survive view switches. */
export function ContextReviewProvider({ children }: { children: ReactNode }) {
  const [review, dispatch] = useReducer(reviewReducer, INITIAL_REVIEW);

  const value = useMemo<ContextReviewValue>(
    () => ({
      review,
      setIncluded: (ids, included) => dispatch({ type: 'set-included', ids, included }),
      setMode: (mode) => dispatch({ type: 'set-mode', mode }),
      setHideEmails: (hide) => dispatch({ type: 'set-hide-emails', hide }),
      startEdit: (generated) => dispatch({ type: 'start-edit', generated }),
      editPackage: (text) => dispatch({ type: 'edit-package', text }),
      discardEdit: () => dispatch({ type: 'discard-edit' }),
    }),
    [review],
  );

  return <ContextReviewContext.Provider value={value}>{children}</ContextReviewContext.Provider>;
}

export function useContextReview(): ContextReviewValue {
  const value = useContext(ContextReviewContext);
  if (!value) throw new Error('useContextReview must be used inside ContextReviewProvider');
  return value;
}
