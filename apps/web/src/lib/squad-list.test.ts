import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSquadList, splitNew } from './squad-list';

/** "7 Ade Bello" for a player with a number, just the name for one without. */
const read = (text: string, opts?: { listNumbers?: boolean }) =>
  parseSquadList(text, opts).players.map((p) =>
    p.jerseyNumber ? `${p.jerseyNumber} ${p.name}` : p.name,
  );

describe('parseSquadList', () => {
  it('reads one player a line, with or without a shirt number', () => {
    expect(read('Ade Bello\n\n  Chidi  Okafor \r\n7 Tunde Bakare')).toEqual([
      'Ade Bello',
      'Chidi Okafor',
      '7 Tunde Bakare',
    ]);
  });

  it('finds the number wherever it was put', () => {
    for (const line of [
      '7 Ade Bello',
      '#7 Ade Bello',
      'No. 7 Ade Bello',
      '7 - Ade Bello',
      '7: Ade Bello',
      '(7) Ade Bello',
      '7️⃣ Ade Bello',
      'Ade Bello 7',
      'Ade Bello #7',
      'Ade Bello (7)',
      'Ade Bello, 7',
      'Ade Bello - 7',
      'Ade Bello\t7',
      '7\tAde Bello\tGK',
    ]) {
      expect(read(line), line).toEqual(['7 Ade Bello']);
    }
    // Kept as written: "007" is a shirt someone chose.
    expect(read('007 Ade Bello')).toEqual(['007 Ade Bello']);
  });

  it('reads names spread over two columns, or written surname first', () => {
    expect(read('Ade\tBello\t7')).toEqual(['7 Ade Bello']);
    expect(read('Ade,Bello,7')).toEqual(['7 Ade Bello']);
    expect(read('Bello, Ade')).toEqual(['Ade Bello']);
  });

  it('keeps names as people write them', () => {
    const names = ['Séan O’Brien', "Kai D'Souza-Reid", 'Zoë', 'José María Núñez', 'محمد علي'];
    expect(read(names.join('\n'))).toEqual(names);
  });

  it('drops bullets, emoji, positions and notes in brackets', () => {
    expect(
      read('- Ade Bello (GK)\n• Chidi Okafor ✅\n⚽ Tunde Bakare (C)\n* Kofi Mensah GK\nSam - CB'),
    ).toEqual(['Ade Bello', 'Chidi Okafor', 'Tunde Bakare', 'Kofi Mensah', 'Sam']);
  });

  it('never lets a phone number, email or birthday into a name', () => {
    for (const line of [
      'Ade Bello 07700 900123',
      'Ade Bello +44 (0)7700 900123',
      'Ade Bello 07700900123',
      'Ade Bello, parent@example.com',
      'Ade Bello 12/03/2014',
      'Ade Bello 2014-03-12',
      'Ade Bello 12 March 2014',
      'Ade Bello 3rd Mar 14',
      'Ade Bello 2014',
      'Ade Bello\t12.03.2014\t07700 900123\tparent@example.com',
    ]) {
      expect(read(line), line).toEqual(['Ade Bello']);
    }
    expect(read('7\tAde Bello\t12/03/2014\t07700900123')).toEqual(['7 Ade Bello']);
    expect(read('Ade Bello 7 - 12/03/2014')).toEqual(['7 Ade Bello']);
  });

  it('leaves alone names that look like months', () => {
    const list = ['7 Marcus Hall', '10 May Lee', '4 Jan Novak', '8 Augusta Mensah'];
    expect(read(list.join('\n'))).toEqual(list);
    expect(read('Marcus Hall 7\nApril Jones 12')).toEqual(['7 Marcus Hall', '12 April Jones']);
  });

  it('drops birthdays however they are written, and notes about a child', () => {
    for (const line of [
      'Ade Bello 12 March',
      'Ade Bello 12th March',
      'Ade Bello March 12, 2014',
      'Ade Bello DOB 12/03/2014',
      'Ade Bello d.o.b. 12.3.14',
      'Ade Bello born 2014',
      'Ade Bello aged 9',
      'Ade Bello - asthma',
      'Ade Bello (mum Sarah 07700 900123)',
      'Ade Bello - Mum: Sarah 07700 900123',
      'Ade Bello, asthma, 07700 900123',
      'Ade Bello tel 07700 900 123',
    ]) {
      expect(read(line), line).toEqual(['Ade Bello']);
    }
    expect(read('Ade, asthma\nChidi\tinhaler')).toEqual(['Ade', 'Chidi']);
  });

  it('takes 1, 2, 3… as the list’s own count, unless told they are shirts', () => {
    const list = '1. Ade Bello\n2. Chidi Okafor\n3. Tunde Bakare\n4.\n5.';
    expect(parseSquadList(list).numbered).toBe(true);
    expect(read(list)).toEqual(['Ade Bello', 'Chidi Okafor', 'Tunde Bakare']);
    expect(read(list, { listNumbers: true })).toEqual([
      '1 Ade Bello',
      '2 Chidi Okafor',
      '3 Tunde Bakare',
    ]);
    // A shirt number beside the count is still a shirt number.
    expect(read('1) Ade Bello 9\n2) Chidi Okafor')).toEqual(['9 Ade Bello', 'Chidi Okafor']);
    expect(read('1/ Ade Bello\n2/ Chidi Okafor')).toEqual(['Ade Bello', 'Chidi Okafor']);
    // Anything but a straight count is shirts.
    expect(read('7. Ade Bello\n10. Chidi Okafor')).toEqual(['7 Ade Bello', '10 Chidi Okafor']);
    expect(parseSquadList('7. Ade Bello\n10. Chidi Okafor').numbered).toBe(false);
  });

  it('reads a list on one line', () => {
    expect(read('Ade Bello, Chidi Okafor, 7 Tunde Bakare')).toEqual([
      'Ade Bello',
      'Chidi Okafor',
      '7 Tunde Bakare',
    ]);
    expect(read('Ade, Chidi, Tunde')).toEqual(['Ade', 'Chidi', 'Tunde']);
    expect(read('Ade Bello, Chidi and Tunde')).toEqual(['Ade Bello', 'Chidi', 'Tunde']);
    expect(read('1. Ade Bello, 2. Chidi Okafor, 3. Tunde')).toEqual([
      'Ade Bello',
      'Chidi Okafor',
      'Tunde',
    ]);
  });

  it('uses nothing older iPhones can’t read', () => {
    // One lookbehind anywhere stops the whole page loading before iOS 16.4.
    expect(readFileSync(new URL('./squad-list.ts', import.meta.url), 'utf8')).not.toMatch(
      /\(\?<[!=]/,
    );
  });

  it('leaves out a parent’s name beside the player’s', () => {
    for (const line of [
      'Ade Bello mum Sarah 07700900123',
      'Ade Bello (Dad: Femi Bello)',
      'Ade Bello / Sarah Bello 07700 900123',
      'Ade Bello, parent Sarah Bello',
    ]) {
      expect(read(line), line).toEqual(['Ade Bello']);
    }
    // Someone else's full name in the next column could be a player: say it was left out.
    expect(parseSquadList('Ade Bello, Sarah Bello\nChidi Okafor')).toMatchObject({
      players: [{ name: 'Ade Bello' }, { name: 'Chidi Okafor' }],
      skipped: ['Sarah Bello'],
    });
  });

  it('knows a team’s title and its sections from its players', () => {
    const list =
      'Harbour FC U12 squad\nUnder-12s\nGoalkeeper\nAde Bello\nDefenders\nTom\nSubs\nSam';
    expect(read(list)).toEqual(['Ade Bello', 'Tom', 'Sam']);
    expect(read('GK: Ade Bello\nDEF: Tom, 7 Sam, Kai\nCB Joe Day')).toEqual([
      'Ade Bello',
      'Tom',
      '7 Sam',
      'Kai',
      'Joe Day',
    ]);
  });

  it('reads messages copied out of a WhatsApp group', () => {
    expect(read('[24/12, 18:03] Coach Dan: 7 Ade Bello\n[24/12, 18:04] Mum: Chidi Okafor')).toEqual(
      ['7 Ade Bello', 'Chidi Okafor'],
    );
    expect(read('24/12/2026, 18:03 - Coach Dan: 7 Ade Bello')).toEqual(['7 Ade Bello']);
  });

  it('says which lines it left out, and ignores ones with nothing on them', () => {
    const { players, skipped } = parseSquadList(
      'Defenders:\nAde Bello\n-----\nName\tNumber\nPlease let me know by Friday if you can make it',
    );
    expect(players).toEqual([{ name: 'Ade Bello' }]);
    expect(skipped).toEqual([
      'Defenders:',
      'Name Number',
      'Please let me know by Friday if you can make it',
    ]);
    expect(parseSquadList('')).toEqual({ players: [], skipped: [], numbered: false });
  });
});

describe('splitNew', () => {
  const players = [{ name: 'Ade Bello' }, { name: 'Chidi Okafor' }, { name: 'ade  bello' }];

  it('leaves out names already there, and repeats within the list', () => {
    expect(splitNew(players, [{ name: 'CHIDI OKAFOR', jerseyNumber: '4' }], 40)).toEqual({
      fresh: [{ name: 'Ade Bello' }],
      already: ['Chidi Okafor', 'ade  bello'],
      over: 0,
    });
  });

  it('takes a new shirt number for the same player, not another one', () => {
    const team = [{ name: 'Ade Bello', jerseyNumber: '7' }];
    expect(splitNew([{ name: 'ade bello', jerseyNumber: '1' }], team, 40)).toMatchObject({
      fresh: [],
      already: ['ade bello'],
    });
  });

  it('keeps two players with one name when the list gives them different shirts', () => {
    const jack = (jerseyNumber: string) => ({ name: 'Jack', jerseyNumber });
    expect(splitNew([jack('7'), jack('9')], [], 40).fresh).toEqual([jack('7'), jack('9')]);
    // One is on the team already: the other isn't, whichever comes first.
    expect(splitNew([jack('9'), jack('7')], [jack('7')], 40).fresh).toEqual([jack('9')]);
    const unnumbered = [{ name: 'Jack', jerseyNumber: null }];
    expect(splitNew([jack('7'), jack('9')], unnumbered, 40).fresh).toEqual([jack('9')]);
    expect(splitNew([jack('7'), jack('7'), { name: 'Jack' }], [], 40).fresh).toEqual([jack('7')]);
  });

  it('stops at the room there is', () => {
    expect(splitNew(players, [], 1)).toMatchObject({ fresh: [{ name: 'Ade Bello' }], over: 1 });
  });
});
