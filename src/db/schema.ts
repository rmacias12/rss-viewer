import { relations } from "drizzle-orm";
import { index, integer, pgTable, serial, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

export const rssFeedCategories = pgTable(
  "rss_feed_categories",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 255 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    nameIdx: uniqueIndex("rss_feed_categories_name_idx").on(table.name),
  })
);

// Just store feed URLs - items are fetched live
export const feeds = pgTable(
  "feeds",
  {
    id: serial("id").primaryKey(),
    url: varchar("url", { length: 2048 }).notNull().unique(),
    name: varchar("name", { length: 255 }),
    categoryId: integer("category_id").references(() => rssFeedCategories.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    urlIdx: uniqueIndex("feeds_url_idx").on(table.url),
    categoryIdx: index("feeds_category_id_idx").on(table.categoryId),
  })
);

export const rssFeedCategoryRelations = relations(rssFeedCategories, ({ many }) => ({
  feeds: many(feeds),
}));

export const feedRelations = relations(feeds, ({ one }) => ({
  category: one(rssFeedCategories, {
    fields: [feeds.categoryId],
    references: [rssFeedCategories.id],
  }),
}));

export type Feed = typeof feeds.$inferSelect;
export type NewFeed = typeof feeds.$inferInsert;
export type RssFeedCategory = typeof rssFeedCategories.$inferSelect;
export type NewRssFeedCategory = typeof rssFeedCategories.$inferInsert;
