// Run: node --test scripts/test   (also runs before every deploy)
// Reading the BGG.CON Virtual Flea Market GeekList (scripts/lib/flea-parse.mjs, 2026-12-16).
// Examples are real wording from the 2026 list (names changed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bbText, priceOf, conditionOf, isSold, isRemoved, soldInComments, latestBid, CLAIM, parseGeeklist } from '../lib/flea-parse.mjs';

test('BGG markup becomes plain text; crossed-out text is kept as ~~…~~', () => {
  assert.equal(bbText('[b]Condition:[/b] [COLOR=#009933]Very Good[/COLOR]'), 'Condition: Very Good');
  assert.equal(bbText('[thing=13]Catan[/thing] and [url=https://x.y]my list[/url] :arrowE:'), 'Catan and my list');
  assert.equal(bbText('[-]BIN: $30[/-] BIN: $25'), '~~BIN: $30~~ BIN: $25');
  assert.equal(bbText('a&amp;#039;b'), "a'b");
});

test('price and type: buy it now wins, then starting bid; crossed-out prices are ignored', () => {
  assert.deepEqual(priceOf('Condition: Very good. Starting Bid (SB): $1 Buy it Now (BIN): $20'), { price: 20, kind: 'b' });
  assert.deepEqual(priceOf('Auction ends 11/8. Starting bid $60'), { price: 60, kind: 'a' });
  assert.deepEqual(priceOf('~~BIN: $30~~ BIN: $25'), { price: 25, kind: 'b' });
  assert.deepEqual(priceOf('$10 Great condition. Like New'), { price: 10, kind: 'b' });
  assert.deepEqual(priceOf('Make me an offer'), { price: 0, kind: '' });
});

test('condition, normalized', () => {
  assert.equal(conditionOf('Version: English Condition: Very Good. From a non-smoking home'), 'Very good');
  assert.equal(conditionOf('Condition: New in shrink'), 'New, sealed');
  assert.equal(conditionOf('BNIS, never opened'), 'New, sealed');
  assert.equal(conditionOf('$10 Great condition. Like New Nonsmoking home.'), 'Like new');
  assert.equal(conditionOf('Includes all promos.'), '');
});

test('sold and removed are told apart', () => {
  assert.equal(isSold('SOLD to Adam K for $10. Version: …'), true);
  assert.equal(isSold('+sold+ Condition: Good'), true);
  assert.equal(isSold('Sold to Adam K (@DeathWarden) for $10.'), true);
  assert.equal(isSold('Never sold before? This is like new'), false, 'a description, not a sold mark');
  assert.equal(isSold('Version: English Language: English Condition: Like New Includes: Sold to: BIN: $15'), false, "the posting tool's empty 'Sold to:' field");
  const sc = (text, bySeller = true) => ({ text, bySeller });
  assert.equal(soldInComments([sc('15 Furnace', false), sc('Sold to Heidi')]), true, 'the seller marked it in a comment');
  assert.equal(soldInComments([sc('SOLD')]), true);
  assert.equal(soldInComments([sc('Sold to Heidi', false)]), false, "a buyer's words don't count");
  assert.equal(soldInComments([sc('Still available!')]), false);
  assert.equal(isRemoved('+removed+ No more space to bring games to con safely.'), true);
  assert.equal(isRemoved('[LISTING WITHDTRAWN]'), true, 'misspelled too');
  assert.equal(isRemoved('Auction closed. ~~Starting Bid: $20~~'), true);
  assert.equal(isRemoved('~~everything crossed out~~'), true);
  assert.equal(isRemoved('BIN: $20'), false);
});

test('latest bid from buyers\' short comments; claims', () => {
  const c = (text, bySeller = false) => ({ text, bySeller });
  assert.equal(latestBid([c('$1 - starting off the bidding :)'), c('$10'), c('$12'), c('I just made an insert on makerworld… '.repeat(5)), c('$13')]), 13);
  assert.equal(latestBid([c('bid $20'), c('$25 is the reserve', true)]), 20, 'the seller\'s own numbers aren\'t bids');
  assert.equal(latestBid([c('Is this still available?')]), 0);
  assert.equal(CLAIM.test("I'll take this for $2."), true);
  assert.equal(CLAIM.test('I’ll buy for $10.'), true);
  assert.equal(CLAIM.test('Does it include the promo?'), false);
});

test('a whole list: rules skipped, non-games named by their first line, comments read', () => {
  const xml = `<geeklist id="1"><editdate_timestamp>1795392198</editdate_timestamp><title>BGG.CON Virtual Flea Market 2026</title>
  <item id="10" objecttype="thing" subtype="boardgame" objectid="340938" objectname="RULES" username="org" postdate="Thu, 03 Sep 2026 22:58:59 +0000"><body>Rules…</body></item>
  <item id="11" objecttype="thing" subtype="boardgame" objectid="318084" objectname="Furnace" username="seller1" postdate="Thu, 01 Oct 2026 03:50:21 +0000">
    <body>Condition: Very good. Starting Bid (SB): $1 Buy it Now (BIN): $20</body>
    <comment username="b1" postdate="Thu, 01 Oct 2026 21:04:02 +0000">$1 - starting off the bidding :)</comment>
    <comment username="seller1" postdate="Fri, 02 Oct 2026 10:00:00 +0000">Thanks!</comment>
    <comment username="b2" postdate="Thu, 08 Oct 2026 10:00:00 +0000">$13</comment></item>
  <item id="12" objecttype="thing" subtype="boardgame" objectid="18291" objectname="Outside the Scope of BGG" username="seller2" postdate="Thu, 01 Oct 2026 04:00:00 +0000">
    <body>+sold+
Vizzles Series 11: Garden Party (jigsaw puzzle)
Condition: New never used. Buy it Now (BIN): $1</body></item></geeklist>`;
  const { title, items } = parseGeeklist(xml);
  assert.equal(title, 'BGG.CON Virtual Flea Market 2026');
  assert.equal(items.length, 2);
  const [furnace, puzzle] = items;
  assert.equal(furnace.price, 20); assert.equal(furnace.bid, 13); assert.equal(furnace.cond, 'Very good');
  assert.equal(furnace.comments.length, 3); assert.equal(furnace.comments[1].bySeller, true);
  assert.equal(puzzle.bggId, 0, 'not a BGG game');
  assert.equal(puzzle.name, 'Vizzles Series 11: Garden Party (jigsaw puzzle)');
  assert.equal(puzzle.sold, true);
});
