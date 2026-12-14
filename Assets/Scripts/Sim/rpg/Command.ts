/**
 * A player's out-of-combat request (dialogue, inventory, shop). The UI never changes a Profile itself: it sends a
 * Command through the Session — applied right away offline, sent to the server online (phase 5) — and reads the
 * result back from the profile and the events ('loot', 'levelUp', 'denied'...).
 *
 *   advance                         next line of the open dialogue
 *   choose      a = choice index    pick a choice of the open dialogue
 *   closeShop                       leave the open shop
 *   buy / sell  item, a = count     trade with the open shop
 *   use         item, member        a consumable on a member (character id)
 *   equip       member, a = weapon uid
 *   levelUp     member, item = exp book, a = count
 *   ascend      member
 *   learnTalent member, item = talent id
 *   resetTalents member (costs gold)
 *   upgradeWeapon a = weapon uid (gold + materials, up to its rarity's cap)
 *   setParty    party = character ids (outside combat only: at a rest shrine)
 *   track       item = quest id ('' = none)
 *   travel      item = waypoint id (attuned): the party goes there
 */
export class Command {
  constructor(
    public type: string,
    public member = '',
    public item = '',
    public a = 0,
    public party: string[] = [],
  ) {}
}
