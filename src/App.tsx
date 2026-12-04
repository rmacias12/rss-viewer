import { ExternalLink, Loader2, LogOut, Moon, Plus, Rss, Settings2, Sun, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";


import { ResponsiveFeedPanel } from "@/components/ResponsiveFeedPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import type { Feed, RssFeedCategory } from "@/db/schema";
import { fetchRSSFeed, type RSSFeed, type RSSFeedItem } from "@/lib/rss";



type FeedWithCategory = Feed & {
  category: RssFeedCategory | null;
};

type FeedEditDraft = {
  url: string;
  name: string;
  categoryId: string;
};

function normalizeUrl(value: string): string {
  return value.trim();
}

function formatDate(value?: string): string {
  if (!value) return "No date";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return format(date, "PPpp");
}

function toPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.body.textContent?.trim() || "No description provided.";
}

function App({ onSignOut }: { onSignOut: () => void }): JSX.Element {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const storedTheme = window.localStorage.getItem("rss-viewer-theme");
    if (storedTheme === "light" || storedTheme === "dark") {
      return storedTheme;
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  const [feedList, setFeedList] = useState<FeedWithCategory[]>([]);
  const [categoryList, setCategoryList] = useState<RssFeedCategory[]>([]);
  const [selectedFeedId, setSelectedFeedId] = useState<number | null>(null);

  const [feedData, setFeedData] = useState<RSSFeed | null>(null);
  const [newFeedUrl, setNewFeedUrl] = useState<string>("");
  const [newFeedName, setNewFeedName] = useState<string>("");
  const [newCategoryName, setNewCategoryName] = useState<string>("");
  const [selectedCategoryIdForNewFeed, setSelectedCategoryIdForNewFeed] = useState<string>("none");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [feedEdits, setFeedEdits] = useState<Record<number, FeedEditDraft>>({});
  const [isSavingFeedById, setIsSavingFeedById] = useState<Record<number, boolean>>({});

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("rss-viewer-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!isManageModalOpen) return;
    const nextDrafts: Record<number, FeedEditDraft> = {};
    for (const feed of feedList) {
      nextDrafts[feed.id] = {
        url: feed.url,
        name: feed.name ?? "",
        categoryId: feed.categoryId ? feed.categoryId.toString() : "none",
      };
    }
    setFeedEdits(nextDrafts);
  }, [isManageModalOpen, feedList]);

  const loadData = useCallback(async () => {
    try {
      const { feeds: mappedFeeds, categories } = await api<{ feeds: FeedWithCategory[]; categories: RssFeedCategory[] }>("state");

      setFeedList(mappedFeeds);
      setCategoryList(categories);
      if (mappedFeeds.length > 0 && !selectedFeedId) {
        setSelectedFeedId(mappedFeeds[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load feeds and categories");
    }
  }, [selectedFeedId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedFeed = useMemo(
    () => feedList.find((feed) => feed.id === selectedFeedId) || null,
    [feedList, selectedFeedId]
  );

  useEffect(() => {
    if (!selectedFeed) return;
    let ignore = false;
    const feedUrl = selectedFeed.url;

    async function loadFeedContent(): Promise<void> {
      setIsLoading(true);
      setError(null);
      setFeedData(null);

      try {
        const result = await fetchRSSFeed(feedUrl);
        if (!ignore) {
          setFeedData(result);
        }
      } catch (err) {
        if (!ignore) {
          setFeedData(null);
          setError(err instanceof Error ? err.message : "Failed to load RSS feed.");
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    }

    void loadFeedContent();
    return () => {
      ignore = true;
    };
  }, [selectedFeed]);

  const canAddFeed = useMemo(() => normalizeUrl(newFeedUrl).length > 0, [newFeedUrl]);
  const canAddCategory = useMemo(() => newCategoryName.trim().length > 0, [newCategoryName]);
  const categoryUsageById = useMemo(() => {
    const usage = new Map<number, number>();
    for (const feed of feedList) {
      if (!feed.categoryId) continue;
      usage.set(feed.categoryId, (usage.get(feed.categoryId) ?? 0) + 1);
    }
    return usage;
  }, [feedList]);

  const getFeedDisplayName = useCallback((feed: FeedWithCategory): string => {
    const normalizedName = feed.name?.trim();
    return normalizedName ? normalizedName : feed.url;
  }, []);

  const getFeedSelectLabel = useCallback(
    (feed: FeedWithCategory): string => {
      const baseLabel = getFeedDisplayName(feed);
      const categoryName = feed.category?.name?.trim();
      if (!categoryName) return baseLabel;
      return `[${categoryName}] - ${baseLabel}`;
    },
    [getFeedDisplayName]
  );

  const handleAddFeed = async (): Promise<void> => {
    const normalized = normalizeUrl(newFeedUrl);

    try {
      const parsed = new URL(normalized);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("invalid protocol");
      }
    } catch {
      setError("Please enter a valid http(s) URL.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const categoryId = selectedCategoryIdForNewFeed === "none" ? null : Number(selectedCategoryIdForNewFeed);
      const newFeed = await api<Feed>("feeds", "POST", {
        url: normalized, name: newFeedName.trim() || null, categoryId,
      });

      const selectedCategory = categoryId
        ? categoryList.find((category) => category.id === categoryId) ?? null
        : null;

      setFeedList((prev) => [{ ...newFeed, category: selectedCategory }, ...prev.filter((f) => f.id !== newFeed.id)]);
      setSelectedFeedId(newFeed.id);
      setNewFeedUrl("");
      setNewFeedName("");
      setSelectedCategoryIdForNewFeed("none");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add feed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddCategory = async (): Promise<void> => {
    const normalized = newCategoryName.trim();
    if (!normalized) return;

    try {
      setError(null);
      const newCategory = await api<RssFeedCategory>("categories", "POST", { name: normalized });

      setCategoryList((prev) => [...prev.filter((c) => c.id !== newCategory.id), newCategory].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedCategoryIdForNewFeed(newCategory.id.toString());
      setNewCategoryName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add category");
    }
  };

  const handleDeleteFeed = async (feedId: number): Promise<void> => {
    try {
      await api("feeds", "DELETE", { id: feedId });
      setFeedList((prev) => prev.filter((feed) => feed.id !== feedId));
      if (selectedFeedId === feedId) {
        const remaining = feedList.filter((feed) => feed.id !== feedId);
        setSelectedFeedId(remaining.length > 0 ? remaining[0].id : null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete feed");
    }
  };

  const handleDeleteCategory = async (categoryId: number): Promise<void> => {
    try {
      await api("categories", "DELETE", { id: categoryId });
      setCategoryList((prev) => prev.filter((category) => category.id !== categoryId));
      setFeedList((prev) =>
        prev.map((feed) =>
          feed.categoryId === categoryId ? { ...feed, categoryId: null, category: null } : feed
        )
      );
      if (selectedCategoryIdForNewFeed === categoryId.toString()) {
        setSelectedCategoryIdForNewFeed("none");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete category");
    }
  };

  const handleFeedEditChange = (feedId: number, updates: Partial<FeedEditDraft>): void => {
    setFeedEdits((prev) => ({
      ...prev,
      [feedId]: {
        ...(prev[feedId] ?? { url: "", name: "", categoryId: "none" }),
        ...updates,
      },
    }));
  };

  const handleSaveFeedDetails = async (feedId: number): Promise<void> => {
    const draft = feedEdits[feedId];
    if (!draft) return;

    const normalizedUrl = normalizeUrl(draft.url);
    try {
      const parsed = new URL(normalizedUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("invalid protocol");
      }
    } catch {
      setError("Please enter a valid http(s) URL when updating a feed.");
      return;
    }

    const normalizedName = draft.name.trim();
    const nextName = normalizedName.length > 0 ? normalizedName : null;
    const nextCategoryId = draft.categoryId === "none" ? null : parseInt(draft.categoryId, 10);

    try {
      setIsSavingFeedById((prev) => ({ ...prev, [feedId]: true }));
      await api("feeds", "PUT", { id: feedId, url: normalizedUrl, name: nextName, categoryId: nextCategoryId });

      const selectedCategory = nextCategoryId
        ? categoryList.find((category) => category.id === nextCategoryId) ?? null
        : null;

      setFeedList((prev) =>
        prev.map((feed) =>
          feed.id === feedId
            ? {
                ...feed,
                url: normalizedUrl,
                name: nextName,
                categoryId: nextCategoryId,
                category: selectedCategory,
              }
            : feed
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update feed details");
    } finally {
      setIsSavingFeedById((prev) => ({ ...prev, [feedId]: false }));
    }
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1440px] px-4 py-4 md:px-6 md:py-6 xl:px-8">
      <Card className="mb-6 overflow-hidden border border-sky-200/60 bg-gradient-to-r from-sky-100 via-cyan-100 to-emerald-100 text-slate-900 shadow-xl dark:border-slate-700 dark:from-slate-900 dark:via-slate-800 dark:to-slate-700 dark:text-slate-50">
        <CardHeader className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between md:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/60 ring-1 ring-sky-200/60 dark:bg-slate-800/70 dark:ring-slate-600">
              <Rss className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <CardTitle className="text-2xl tracking-tight">RSS Feed Viewer</CardTitle>
              <CardDescription className="text-slate-700 dark:text-slate-300">
                Your daily reading, all in one place.
              </CardDescription>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0" role="group" aria-label="Page controls">
            <Button
              variant="outline"
              size="sm"
              className="h-11 border-slate-300/70 bg-white/70 text-slate-900 hover:bg-white dark:border-slate-300/30 dark:bg-slate-900/20 dark:text-slate-50 dark:hover:bg-slate-900/40"
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-11 text-slate-700 hover:bg-white/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-700/70 dark:hover:text-white"
              onClick={onSignOut}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </CardHeader>
      </Card>

      <div className="space-y-6 md:grid md:gap-6 md:space-y-0 md:grid-cols-[minmax(0,1fr)_320px]">
        <ResponsiveFeedPanel>{(close) => (
          <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-xl">Feeds</CardTitle>
            <CardDescription>Pick a saved feed or add a new one.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="feed-select">Saved feeds</Label>
              <Select
                value={selectedFeedId?.toString() || ""}
                onValueChange={(value) => { setSelectedFeedId(parseInt(value, 10)); close(); }}
                disabled={feedList.length === 0}
              >
                <SelectTrigger id="feed-select" className="w-full" title={selectedFeed?.url}>
                  <SelectValue placeholder={feedList.length === 0 ? "No feeds" : "Choose a feed"} />
                </SelectTrigger>
                <SelectContent className="max-w-[var(--radix-select-trigger-width)]">
                  {feedList.map((feed) => (
                    <SelectItem key={feed.id} value={feed.id.toString()} title={feed.url}>
                      {getFeedSelectLabel(feed)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-feed">New RSS URL</Label>
              <Input
                id="new-feed"
                placeholder="https://example.com/feed.xml"
                value={newFeedUrl}
                onChange={(e) => setNewFeedUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddFeed();
                  }
                }}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-feed-name">New feed name (optional)</Label>
              <Input
                id="new-feed-name"
                placeholder="NYTimes Technology"
                value={newFeedName}
                onChange={(e) => setNewFeedName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddFeed();
                  }
                }}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-feed-category">Category (optional)</Label>
              <Select value={selectedCategoryIdForNewFeed} onValueChange={setSelectedCategoryIdForNewFeed}>
                <SelectTrigger id="new-feed-category" className="w-full">
                  <SelectValue placeholder="No category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No category</SelectItem>
                  {categoryList.map((category) => (
                    <SelectItem key={category.id} value={category.id.toString()}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button className="w-full" onClick={() => void handleAddFeed()} disabled={!canAddFeed || isLoading}>
              <Plus className="h-4 w-4" />
              Add feed
            </Button>

            <div className="space-y-2 border-t pt-4">
              <Label htmlFor="new-category">New category</Label>
              <Input
                id="new-category"
                placeholder="Technology"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddCategory();
                  }
                }}
              />
              <Button
                className="w-full"
                variant="outline"
                onClick={() => void handleAddCategory()}
                disabled={!canAddCategory}
              >
                <Plus className="h-4 w-4" />
                Add category
              </Button>
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
                {categoryList.length === 0 && <p className="text-xs text-muted-foreground">No categories yet.</p>}
                {categoryList.map((category) => (
                  <div key={category.id} className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm" title={category.name}>
                      {category.name}
                      <span className="ml-2 text-xs text-muted-foreground">
                        ({categoryUsageById.get(category.id) ?? 0})
                      </span>
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => void handleDeleteCategory(category.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <Button className="w-full" variant="outline" onClick={() => setIsManageModalOpen(true)}>
              <Settings2 className="h-4 w-4" />
              Manage feeds
            </Button>
          </CardContent>
        </Card>
        )}</ResponsiveFeedPanel>
        <Card className="min-w-0 md:order-1">
          <CardHeader>
            <CardTitle className="text-xl">Feed Items</CardTitle>
            <CardDescription>
              {feedData?.title ?? (selectedFeed ? "Loading..." : "Select a feed to view items")}
            </CardDescription>
            {selectedFeed && (
              <p className="text-sm text-muted-foreground">
                Source: <span className="font-medium text-foreground">{getFeedDisplayName(selectedFeed)}</span>
              </p>
            )}
            {selectedFeed?.category?.name && (
              <p className="text-sm text-muted-foreground">
                Category: <span className="font-medium text-foreground">{selectedFeed.category.name}</span>
              </p>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoading && (
              <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="h-10 w-10 animate-spin text-primary" />
                <p className="text-sm">Loading feed...</p>
              </div>
            )}

            {!isLoading && error && (
              <Alert className="border-destructive/40 bg-destructive/5">
                <AlertTitle>Could not load feed</AlertTitle>
                <AlertDescription>
                  {error}. Feed requests are handled by the server; the source may be unavailable.
                </AlertDescription>
              </Alert>
            )}

            {!isLoading && !error && feedData?.items.length === 0 && (
              <Alert>
                <AlertTitle>No items found</AlertTitle>
                <AlertDescription>This feed returned no entries.</AlertDescription>
              </Alert>
            )}

            {!isLoading &&
              !error &&
              feedData?.items.map((item: RSSFeedItem) => (
                <Card key={item.id} className="border border-border/80">
                  <CardHeader className="space-y-2 pb-3">
                    <CardTitle className="text-lg leading-snug">{item.title}</CardTitle>
                    <CardDescription>{formatDate(item.pubDate)}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="line-clamp-4 text-sm leading-6 text-muted-foreground">
                      {toPlainText(item.description)}
                    </p>
                    <a
                      className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                      href={item.link}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Read article
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </CardContent>
                </Card>
              ))}
          </CardContent>
        </Card>


      </div>

      <Dialog open={isManageModalOpen} onOpenChange={setIsManageModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Manage Feeds</DialogTitle>
            <DialogDescription>Update feed names/categories or remove feeds you no longer want to follow.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[300px] overflow-y-auto py-4">
            <div className="space-y-2">
              {feedList.map((feed) => (
                <div key={feed.id} className="space-y-2 rounded-md border p-3 hover:bg-muted/50">
                  <Input
                    value={feedEdits[feed.id]?.url ?? feed.url}
                    onChange={(e) => handleFeedEditChange(feed.id, { url: e.target.value })}
                    placeholder="Feed URL"
                    className="h-8"
                  />
                  <Input
                    value={feedEdits[feed.id]?.name ?? ""}
                    onChange={(e) => handleFeedEditChange(feed.id, { name: e.target.value })}
                    placeholder="Feed name (optional)"
                    className="h-8"
                  />
                  <div className="flex items-center gap-2">
                    <Select
                      value={feedEdits[feed.id]?.categoryId ?? "none"}
                      onValueChange={(value) => handleFeedEditChange(feed.id, { categoryId: value })}
                    >
                      <SelectTrigger className="h-8">
                        <SelectValue placeholder="No category" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No category</SelectItem>
                        {categoryList.map((category) => (
                          <SelectItem key={category.id} value={category.id.toString()}>
                            {category.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => void handleSaveFeedDetails(feed.id)}
                      disabled={isSavingFeedById[feed.id]}
                    >
                      {isSavingFeedById[feed.id] ? "Saving..." : "Save"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => void handleDeleteFeed(feed.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {feedList.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No feeds saved.</p>}
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setIsManageModalOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

export default App;
