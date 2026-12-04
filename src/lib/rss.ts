import { api } from "./api";

export interface RSSFeedItem {
  id: string;
  title: string;
  description: string;
  link: string;
  pubDate?: string;
}

export interface RSSFeed {
  title: string;
  description?: string;
  link?: string;
  items: RSSFeedItem[];
}

const textFrom = (parent: Element, selectors: string[]): string => {
  for (const selector of selectors) {
    const value = parent.querySelector(selector)?.textContent?.trim();
    if (value) {
      return value;
    }
  }
  return "";
};

export async function fetchRSSFeed(feedUrl: string): Promise<RSSFeed> {
  const { xml } = await api<{ xml: string }>("rss", "POST", { url: feedUrl });
  const doc = new DOMParser().parseFromString(xml, "application/xml");

  if (doc.querySelector("parsererror")) {
    throw new Error("The feed response could not be parsed as XML.");
  }

  const channel = doc.querySelector("channel");
  const feedTitle =
    channel?.querySelector("title")?.textContent?.trim() ??
    doc.querySelector("feed > title")?.textContent?.trim() ??
    "Untitled Feed";

  const feedDescription =
    channel?.querySelector("description")?.textContent?.trim() ??
    doc.querySelector("feed > subtitle")?.textContent?.trim() ??
    "";

  const feedLink =
    channel?.querySelector("link")?.textContent?.trim() ??
    doc.querySelector("feed > link")?.getAttribute("href")?.trim() ??
    "";

  const rssItems = Array.from(doc.querySelectorAll("channel > item")).map((item, index) => {
    const title = textFrom(item, ["title"]);
    const description = textFrom(item, ["description", "content\\:encoded", "encoded"]);
    const link = textFrom(item, ["link"]);
    const pubDate = textFrom(item, ["pubDate", "date", "dc\\:date"]);

    return {
      id: textFrom(item, ["guid"]) || `${link}-${index}`,
      title: title || "Untitled article",
      description,
      link: safeLink(link),
      pubDate: pubDate || undefined,
    };
  });

  const atomEntries = Array.from(doc.querySelectorAll("feed > entry")).map((entry, index) => {
    const title = textFrom(entry, ["title"]);
    const description = textFrom(entry, ["summary", "content"]);
    const link =
      entry.querySelector("link[rel='alternate']")?.getAttribute("href")?.trim() ??
      entry.querySelector("link")?.getAttribute("href")?.trim() ??
      "";
    const pubDate = textFrom(entry, ["published", "updated"]);

    return {
      id: textFrom(entry, ["id"]) || `${link}-${index}`,
      title: title || "Untitled article",
      description,
      link: safeLink(link),
      pubDate: pubDate || undefined,
    };
  });

  const items = rssItems.length > 0 ? rssItems : atomEntries;

  return {
    title: feedTitle,
    description: feedDescription || undefined,
    link: feedLink || undefined,
    items,
  };
}

function safeLink(value: string): string {
  try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) ? url.href : "#"; }
  catch { return "#"; }
}
