import { BggItem } from '../model/bgg.model';
import { SearchGame } from '../service/local-search.service';

/**
 * A game record built from the phone's saved search list, for when the live one can't be had
 * (Library preview rows, offline, Tabletop.Events down). status_unknown: the saved list has no
 * Available / Out, so nothing may claim either. Moved here from LibraryComponent (outage tests,
 * 2026-12-16) so GameLookup can use it too.
 */
export function itemFromSaved(g: SearchGame): BggItem {
  return {
    id: g.id, name: g.name, bgg_icon_uri: g.thumb, bgg_id: g.bggId,
    min_players: g.minPlayers, max_players: g.maxPlayers, min_play_time: g.minMinutes, max_play_time: g.maxMinutes,
    custom_fields: { Location: g.shelf } as BggItem['custom_fields'],
    checkout_count: g.checkouts, is_checked_out: 0, last_checkout_date: '', last_checkin_date: '',
    status_unknown: true,
  } as BggItem;
}
