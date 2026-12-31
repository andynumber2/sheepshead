// The rules page, as players read it. This text is written by hand. It is not
// generated from docs/RULES.md and does not have to match its wording.
// Do not add, change, or remove any of it without approval. When a rule is new,
// changed, or gone, suggest wording instead. See "RULES Sync" in CLAUDE.md.
export const HEADINGS = {
  summary: 'The game in short',
  trumpOrder: 'Trump, highest first:',
  card: 'Card',
  points: 'Points',
  scoring: 'Scoring',
  result: 'Result',
  scores: 'Scores',
  multiply: 'These multiply each other and every score above:',
  raises: 'What raises the stakes',
  stakes: 'Stakes',
}

export const SUMMARY = [
  'Sheepshead is a trick-taking card game for 5 players with 32 cards. All Queens, all Jacks, and all Diamonds are trump: 14 cards.',
  'Starting left of the dealer, each player may pick up the two-card blind or pass. The picker buries two cards, then calls a partner by naming a card. The holder of that card is the partner. The picker may also play alone.',
  'Players must follow suit if they can, and trump counts as one suit. The highest trump wins the trick, or the highest card of the led suit if no trump was played. The winner leads the next trick.',
  "The picker's team needs 61 or more of the 120 points to win.",
]

export const TRUMP_ORDER = ['QC', 'QS', 'QH', 'QD', 'JC', 'JS', 'JH', 'JD', 'AD', '10D', 'KD', '9D', '8D', '7D']

export const CARD_VALUES = [['Ace', 11], ['10', 10], ['King', 4], ['Queen', 3], ['Jack', 2], ['9, 8, 7', 0]]

export const RULES = [
  {
    id: 'everyone-passes',
    optionKey: 'no_pick_variant',
    paragraphs: ['When all five players pass, the game does one of three things.'],
    parts: [
      { name: 'Doublers', text: 'No hand is played. The stakes double and a new hand is dealt, until someone picks. Stakes return to normal after one completed hand.', example: 'Everyone passes twice in a row. The next hand is played for ×4.' },
      { name: 'Leasters', text: 'Everyone plays alone. The player with the fewest points wins, but only if they took at least one trick. On a tie, the player who took fewer tricks wins. The blind goes to the winner of the last trick.', example: 'The player with the fewest points, who took at least one trick, gains 4. Everyone else loses 1.' },
      { name: 'Schwanzers', text: "No cards are played. Every player's hand is scored: 3 points for each Queen, 2 for each Jack, and 1 for each other Diamond. The most points loses. On a tie, the player with the most powerful trump card loses.", example: 'The player with the most Schwanzer points loses 4. Everyone else gains 1.' },
    ],
  },
  {
    id: 'show-partner',
    optionKey: 'reveal_partner',
    paragraphs: ['Identify the partner once they play the called card. The partner always sees their own tag.'],
    example: "A♣ was called and Kim plays it. Kim's seat is marked Partner for everyone.",
  },
  {
    id: 'double-on-the-bump',
    optionKey: 'double_on_bump',
    paragraphs: ["If the picker's team loses, the stakes of the hand double, on top of everything else that raised them."],
    example: "The picker's team takes 55 points and loses. The picker loses 4 instead of 2, the partner loses 2 instead of 1, and each opponent gains 2 instead of 1.",
  },
  {
    id: 'johnny-blitz',
    optionKey: 'johnny_blitz',
    paragraphs: ['A blitz forces you to pick and doubles the hand. It is always allowed with both black Queens or both red Queens. With this on, three or more Jacks in your dealt hand let you blitz too. You cannot Johnny blitz and regular blitz on the same hand.'],
    example: 'You are dealt J♣, J♥ and J♦. On your turn to pick, you may blitz.',
  },
  {
    id: 'misdeal',
    optionKey: 'misdeal',
    paragraphs: ['A player whose six dealt cards are all 7s, 8s, or 9s of Clubs, Spades, or Hearts has been misdealt. Every hand and the blind are shown to the table. No scores change, and any doubled stakes carry over to the next hand.'],
    example: 'You are dealt 7♣, 8♣, 9♣, 7♠, 8♥ and 9♥. All hands are shown and the same dealer deals again.',
  },
  {
    id: 'brent-rule',
    optionKey: 'brent_rule',
    paragraphs: ["This applies only when the picker has a partner and their team takes no tricks. With it on, only the picker pays, and the partner loses nothing. With it off, they split the loss as usual."],
    example: "The picker's team takes no tricks with Double on the bump off, and nothing else raised the stakes. Rule on: the picker loses 9, the partner nothing. Rule off: the picker loses 6, the partner 3.",
  },
]

export const SCORING = [
  ["Picker's team wins", 'Picker +2, partner +1, each opponent -1'],
  ['Picker wins alone', 'Picker +4, each opponent -1'],
  ["Picker's team loses", 'Picker -2, partner -1, each opponent +1'],
  ['Picker loses alone', 'Picker -4, each opponent +1'],
]

export const MULTIPLIERS = [
  ["Schneider: the picker's team wins with 91 points or more, or loses with 30 or fewer", '×2'],
  ['Schwarz: one side takes all six tricks (counts instead of Schneider)', '×3'],
  ['Doubler: for each time everyone passed', '×2'],
  ['Crack, then recrack', '×2, then ×4'],
  ['Blitz', '×2'],
  ["Double on the bump, when the picker's team loses", '×2'],
]
