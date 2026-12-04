import { useState, useSyncExternalStore, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { SlidersHorizontal, X } from 'lucide-react';
import { Button } from './ui/button';

const desktopQuery = '(min-width: 768px)';
function subscribe(onChange: () => void) {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
function isDesktop() { return window.matchMedia(desktopQuery).matches; }

export function ResponsiveFeedPanel({ children }: { children: (close: () => void) => ReactNode }) {
  const desktop = useSyncExternalStore(subscribe, isDesktop, () => false);
  if (desktop) return <aside aria-label="Feeds and filters" className="md:order-2 min-w-0">{children(() => {})}</aside>;

  return <MobileFeedDrawer>{children}</MobileFeedDrawer>;
}

function MobileFeedDrawer({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sticky top-3 z-40 self-start">
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger asChild>
          <Button variant="outline" className="w-full justify-between bg-background shadow-md">
            <span className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" />Feeds &amp; filters</span>
          </Button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="feed-drawer-overlay fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content className="feed-drawer fixed inset-y-0 right-0 z-50 flex h-[100dvh] w-[min(90vw,24rem)] flex-col border-l bg-background shadow-2xl">
            <header className="flex shrink-0 items-start justify-between gap-3 border-b p-4 pt-[max(1rem,env(safe-area-inset-top))]">
              <div>
                <Dialog.Title className="text-lg font-semibold">Feeds &amp; filters</Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-muted-foreground">Choose a feed or manage your sources.</Dialog.Description>
              </div>
              <Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close feeds and filters"><X className="h-5 w-5" /></Button></Dialog.Close>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {children(() => setOpen(false))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
