/**
 * Response shapes from the Tabletop.Events API (added in the Dec 15, 2026 audit, replacing
 * `http.get<any>` in the services that read it).
 *
 * A list endpoint answers { result: { items: [...], paging: {...} } } and a single record answers
 * { result: {...} }. Records are loose: numbers and 0/1 flags often arrive as strings ("1"), and
 * text fields can be null. So each mapper still converts what it reads (Number(x),
 * (x || '').trim(), x == 1); these types only list which fields exist, so a typo is caught.
 */

/** A number or 0/1 flag; Tabletop.Events sends some as strings. */
type TteNumber = number | string | null;

/**
 * The fields the app reads from Tabletop.Events records (events, exhibitors, prototypes, info
 * pages, news posts, library games). Fields other than id are optional: each endpoint sends its own subset.
 */
export interface TteRecord {
  /** Every record has one. */
  id: string;
  name?: string;
  description?: string;
  long_description?: string;
  synopsis?: string;
  status?: string;
  view_uri?: string;
  // Events
  start_date?: string;
  end_date?: string;
  duration?: TteNumber;
  type_id?: string;
  room_name?: string;
  space_name?: string;
  max_quantity?: TteNumber;
  available_quantity?: TteNumber;
  wait_count?: TteNumber;
  private?: TteNumber;
  published_to_schedule?: TteNumber;
  trashed?: TteNumber;
  is_cancelled?: TteNumber;
  age_range?: string;
  more_info_uri?: string;
  // Exhibitors
  website_uri?: string;
  sponsor_only?: TteNumber;
  // Prototypes
  min_players?: TteNumber;
  max_players?: TteNumber;
  play_time?: TteNumber;
  interested_count?: TteNumber;
  // Info pages and news posts
  description_html?: string;
  is_link?: TteNumber;
  link_uri?: string;
  published?: TteNumber;
  date_posted?: string;
  body_html?: string;
  // Library games
  last_checkout_date?: string;
  last_checkin_date?: string;
}

/** A list endpoint's answer (one page). */
export interface TteList<T = TteRecord> {
  result?: {
    items?: T[];
    paging?: { total_pages?: TteNumber; total_items?: TteNumber };
  };
}

/** A single record's answer, or a list's (desk activity reads both). */
export interface TteAnswer {
  result?: TteRecord & { items?: TteRecord[] };
}
