import { FileText, Globe, Images, Layers, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useNetwork } from '../features/capture/NetworkProvider';
import { useContextReview } from '../features/context/ContextReviewProvider';
import { usePageContent } from '../features/context/PageContentProvider';
import { useScreenshots } from '../features/screenshots/ScreenshotsProvider';
import { NAV_ITEMS, type ViewId } from './navigation';
import { useViewNavigation } from './ViewSwitcher';

const ICONS: Record<ViewId, LucideIcon> = {
  browser: Globe,
  screenshots: Images,
  context: FileText,
};

/**
 * Slim left rail holding the app mark and the three views. The browser, screenshots, and
 * context views keep their own toolbars; the rail carries the counts that used to sit in them.
 */
export function AppRail() {
  const { activeView, setActiveView } = useViewNavigation();
  const { screenshots } = useScreenshots();
  const { pages } = usePageContent();
  const { review } = useContextReview();
  const { network } = useNetwork();

  const counts = useMemo(() => {
    const contextIds = [
      ...screenshots.map((shot) => `screenshot:${shot.id}`),
      ...pages.map((page) => `page:${page.id}`),
    ];
    const included =
      contextIds.filter((id) => review.excluded[id] !== true).length +
      network.entries.filter((entry) => review.optedIn[`network:${entry.id}`] === true).length;
    return { screenshots: screenshots.length, context: included } as Partial<
      Record<ViewId, number>
    >;
  }, [review.excluded, review.optedIn, screenshots, pages, network.entries]);

  return (
    <nav className="app-rail" aria-label="App views">
      <span className="app-mark" title="AI Context Bridge" aria-hidden="true">
        <Layers size={15} strokeWidth={2.25} />
      </span>
      {NAV_ITEMS.map((item) => {
        const Icon = ICONS[item.id];
        const count = counts[item.id] ?? 0;
        return (
          <button
            key={item.id}
            type="button"
            className="rail-btn"
            aria-label={count > 0 ? `${item.label} (${count})` : item.label}
            aria-current={item.id === activeView ? 'page' : undefined}
            title={item.label}
            onClick={() => setActiveView(item.id)}
          >
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            {count > 0 && <span className="rail-badge">{count}</span>}
          </button>
        );
      })}
    </nav>
  );
}
