// Every phrase the app shows. Andy approved this wording: change it only when
// he asks. A phrase he has not seen yet is marked NEW.
// Functions take text that is ready to show: names, and card labels such as "A♣".

const points = n => (n === 1 ? '1 point' : `${n} points`)

const withPoints = (text, n) => (n === null ? text : `${text}, ${points(n)}`)

// "Andy", "Andy and Sam", "Andy, Sam and Kim"
export function listNames(names) {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// +3, 0, -2
export const signed = n => (n > 0 ? `+${n}` : String(n))

export const words = {
  you: 'You',
  suits: { C: 'clubs', S: 'spades', H: 'hearts', D: 'diamonds', T: 'trump' },
  underCard: 'Under card',
  hiddenCard: 'Hidden card',
  theUnderCard: 'the under card',
  winning: 'winning',                           // NEW (screen readers only)
  winningTag: 'Winning',
  points,
  cancel: 'Cancel',
  back: 'Back',
  confirm: 'Confirm',
  done: 'Done',
  loading: 'Loading…',
  backToLobby: 'Back to lobby',
  backToTable: 'Back to the table',
  tryAgain: 'Try again',

  // Top bar
  called: 'Called:',
  playingAlone: 'Playing alone',
  isAlone: 'is alone',
  areAlone: 'are alone',
  leaster: 'Leaster',
  trickOf: n => `Trick ${n} of 6`,
  picking: 'Picking',
  burying: 'Burying',                           // NEW
  calling: 'Calling',                           // NEW
  misdeal: 'Misdeal',
  menu: 'Menu',
  stakesButton: n => `Stakes ×${n}: see why`,   // NEW (screen readers only)

  // Seats
  today: 'Today',
  lifetime: 'Lifetime',
  thisGame: 'This game',
  botPlayer: 'Bot player',
  botSuffix: '(bot)',
  emptySeat: 'Empty seat',
  marks: { picker: 'Picker', alone: 'Alone', partner: 'Partner', passed: 'Passed', dealer: 'Dealer', admin: 'Admin', away: 'Away' },
  blitzMark: { black: 'Black Blitz', red: 'Red Blitz', johnny: 'Johnny Blitz' },
  replaceWithBot: name => `Replace ${name} with bot`,

  // Status line
  pickTheBlind: 'Pick the blind?',
  buryTwo: 'Tap 2 cards to bury',
  callPartner: 'Call your partner',
  callAnAce: 'Call an ace',
  placeUnderFor: ace => `Place an under card for ${ace} Under`,
  yourTurn: 'Your turn',
  yourLead: 'Your lead',
  theirTurn: name => `${name}'s turn`,
  // The points are left out when a hidden under card makes them unknown.
  takesIt: (name, card, n) => withPoints(`${name} takes it with ${card}`, n),
  youTakeIt: (card, n) => withPoints(`You take it with ${card}`, n),
  youTookLead: n => `You took ${points(n)}. Your lead`,
  cracked: (name, n) => `${name} cracked. Stakes are now ×${n}`,
  recracked: (name, n) => `${name} recracked. Stakes are now ×${n}`,
  // Asked of a player who may crack. `blitz` is a blitz mark, or null; `card` is
  // null when the picker plays alone.
  mayCrack: (name, blitz, card) => {
    if (card && blitz) return `${name} picked with a ${blitz} and called ${card}. Crack?`
    if (card) return `${name} picked and called ${card}. Crack?`
    if (blitz) return `${name} picked alone with a ${blitz}. Crack?`
    return `${name} picked and is playing alone. Crack?`
  },
  connectionLost: 'Connection lost. Trying again',
  watching: 'You are watching',
  botPlaysForYou: 'A bot is playing for you',
  takeSeatBack: 'Take my seat back',

  // When nobody picks
  everyonePassed: 'Everyone passed',
  stakesNow: n => `Stakes are now ×${n}`,
  leasterStarts: 'Leaster: fewest points wins',

  // Decisions
  pass: 'Pass',
  pick: 'Pick',
  blitz: { black: 'Black Blitz?', red: 'Red Blitz?', johnny: 'Johnny Blitz?' },
  chosen: (n, pts) => `${n} of 2 chosen, ${points(pts)}`,
  bury: 'Bury',
  buryCards: (a, b) => `Bury ${a} and ${b}`,
  holderIsPartner: { ace: 'The holder of the called ace is your partner', ten: 'The holder of the called 10 is your partner', king: 'The holder of the called king is your partner' },
  mustCall: {
    ten: "You hold all three fail aces. You'll be forced to play the Ace of the called suit when that suit is led.",
    king: "You hold all fail aces and tens. You'll be forced to play your A and 10 of the called suit when it's led.",
  },
  under: 'Under',
  underNeeded: 'You hold no fail card of any callable suit. Place an under card and call Under:',
  underExplain: 'Choose any card to place face-down as the under card. It has no power; it must be played when the called suit is led.',
  callCard: name => `Call ${name}`,              // NEW (screen readers only)
  noCall: 'No valid suit to call. Contact the game admin.',
  alone: 'Alone',
  aloneQuestion: 'Play alone against all four?',
  crack: 'Crack (×2)',
  recrack: 'Recrack (×4)',
  suggested: 'Suggested',

  // Last trick
  lastTrick: 'Last trick',
  lastTrickButton: (name, n) => (n === null ? `Last: ${name}` : `Last: ${name}, ${n}`),
  lastTrickLine: (leader, led, winner, card, n) => withPoints(`${leader} led ${led}. ${winner} took it with ${card}`, n),
  lastTrickKept: (leader, led, n) => withPoints(`${leader} led ${led} and took it`, n),
  noTricks: 'No tricks played yet',

  // Result
  won: (names, n) => `${names} won with ${points(n)}`,
  wonAlone: (name, n) => `${name} won alone with ${points(n)}`,
  wonLeaster: (name, n) => `${name} won the Leaster with ${points(n)}`,
  lostSchwanzer: (name, n) => `${name} loses the Schwanzer with ${points(n)}`,
  youLostSchwanzer: n => `You lose the Schwanzer with ${points(n)}`,
  schwanzerPoints: 'Schwanzer points',
  reasons: {
    schneider: 'Schneider', schwarz: 'Schwarz', doubler: 'Doubler', crack: 'Crack', recrack: 'Recrack', blitz: 'Blitz',
    double_on_bump: 'Double on the bump',
  },
  reason: (name, times) => `${name} ×${times}`,
  brentRulePays: 'Brent rule: only the picker pays',
  nextHand: 'Next hand',
  nextHandYourTurn: 'Next hand: your turn',
  seeHand: 'See the whole hand',
  handRecap: n => `Hand ${n} Recap`,
  finalScores: 'Final scores',                    // NEW
  missed: n => (n === 1 ? '1 earlier hand finished while this was open. See hand history' : `${n} earlier hands finished while this was open. See hand history`),

  // Hand history
  handHistory: 'Hand history',
  thisHand: 'This hand',                          // NEW
  nothingYet: 'Nothing yet',                      // NEW
  finishedHands: 'Finished hands',                // NEW
  noHands: 'No finished hands yet',               // NEW
  earlierHands: 'Show earlier hands',             // NEW
  historyFailed: 'Could not load hand history',   // NEW
  handWon: (n, names, pts) => `Hand ${n}: ${names} won, ${points(pts)}`,
  // One person as the subject: the viewer is "You".
  handAlone: (n, name, pts) => `Hand ${n}: ${name} won alone, ${points(pts)}`,           // NEW
  handLeaster: (n, name, pts) => `Hand ${n}: ${name} won the Leaster, ${points(pts)}`,   // NEW
  handSchwanzer: (n, name, pts, second, secondPts) => `Hand ${n}: ${name} lost the Schwanzer, ${points(pts)} to ${second}'s ${secondPts}`,
  handPassed: n => `Hand ${n}: everyone passed, stakes doubled`,
  handMisdeal: n => `Hand ${n}: misdeal`,
  handUnknown: n => `Hand ${n}`,

  // Menu
  // Says exactly where the game is, for reporting a problem.
  whereWeAre: (game, hand, trick) => (trick === null ? `Game ${game}, hand ${hand}` : `Game ${game}, hand ${hand}, trick ${trick}`),
  scores: 'Scores',
  gameOptions: 'Game options',
  optionsApplyNext: 'Changes take effect next hand',
  optionsAdminOnly: 'Only the game admin can change these',
  mySettings: 'My settings',
  showSuggestion: 'Show Bot Suggestion',
  showSuggestionHint: "Highlights the card the bot would play on your turn. Purely advisory: useful for learning the game or comparing against the bot's strategy.",
  leaveAfter: 'Leave after this hand',
  stayAfter: 'Stay after this hand',
  leaveNow: 'Leave now',
  admin: 'Admin',
  makeAdmin: name => `Make admin (${name})`,
  removeBotAfter: name => `Remove after this hand (${name})`,
  keepBot: name => `Keep this bot (${name})`,
  endGame: 'End game',
  leaveGame: 'Leave game',
  ask: {
    leaveNow: 'Leave now? A bot will finish this hand for you, and its result counts toward your score.',
    leaveNowLast: "Leave now? You're the last player, so the game will end and this hand won't count.",
    leaveGame: 'Leave this game?',
    endGame: 'End this game for everyone?',
    endGameHand: "End this game for everyone? The current hand won't count.",
    ownAdmin: 'You are about to remove your own admin access. You will be locked out of admin features immediately. Are you sure?',
    deleteAccount: name => `Delete account "${name}"? This cannot be undone.`,
  },
  deleteAccount: 'Delete account',
  removeAccess: 'Remove my access',               // NEW

  // Recap and replay
  recap: {
    missing: 'Recap not available.',
    failed: 'Failed to load recap.',
    playedOn: (gameId, date) => (date ? `Game #${gameId} · played ${date}` : `Game #${gameId}`),
    passed: 'Everyone passed. Stakes doubled for the next hand.',
    misdealt: name => `${name} had no face, no ace, no trump, no points. The hand was dealt again.`,
    calledCard: 'Called card',
    blindPickedUp: 'Blind (picked up)',
    pickerBuried: 'Picker buried',
    tricks: 'Tricks',                             // NEW
    trick: n => `Trick ${n}`,
    pointsShort: 'Points',                        // NEW
    openHint: 'Tap a card to see the hand step by step from there.',   // NEW
    final: 'Final',
    openReplay: 'Step by step',                   // NEW
  },
  replay: {
    title: n => `Hand ${n}: step by step`,        // NEW
    missing: 'Replay not available.',
    failed: 'Failed to load replay.',
    action: (n, total) => `Action ${n} of ${total}`,
    start: 'Start', prevTrick: 'Prev trick', back: 'Back', step: 'Step', nextTrick: 'Next trick', end: 'End',
    auto: 'Auto', pause: 'Pause', speed: 'Speed', position: 'Position in the hand',   // NEW (speed, position)
    backToRecap: 'Back to simple recap',
    engine: 'Engine state',
    phase: 'Phase', lastAction: 'Action', by: 'By',
  },

  // Misdeal
  misdealHeading: name => `Misdeal: ${name} has no face, no ace, no trump, no points`,
  misdealt: 'Misdealt',
  blind: 'Blind',
  dealAgain: 'Deal again',
  dealAgainIn: s => (s === 1 ? 'You can deal again in 1 second' : `You can deal again in ${s} seconds`),
  waitingForRedeal: 'Waiting for a player to deal again',

  // Test mode
  testControls: 'Test mode',
  actingFor: name => `Acting for ${name}`,
  actingForTask: (name, task) => `Acting for ${name}: ${task.charAt(0).toLowerCase()}${task.slice(1)}`,
  allHands: 'All hands',
  undoCard: 'Undo card',
  undoTrick: 'Undo trick',

  // Other game screens
  gameNotFound: 'Game not found',
  gameOver: 'Game Over',
  gameEnded: 'This game has ended',
  notInGame: 'You are not in this game',
  paused: 'The game is paused until all five seats are taken',
  youLeft: 'You left the game',
  botTookSeat: 'A bot took your seat',
  waitingForPlayers: n => `Waiting for players… (${n}/5)`,
  fillWithBots: 'Fill with bots',
  lastHand: 'Last hand',
  turnUpright: 'Turn your phone upright',

  // Lobby
  lobby: 'Lobby',
  account: 'Account',                             // NEW
  siteAdmin: 'Site admin',                        // NEW
  signOut: 'Sign out',
  build: hash => `Build ${hash}`,
  newGame: 'New game',
  createGame: 'Create a game',
  create: 'Create',
  gameName: 'Game name',
  yourGame: name => `You are in ${name}`,
  rejoin: 'Rejoin',
  seatTaken: name => `A bot is playing your seat in ${name}`,
  takeItBack: 'Take it back',
  games: 'Games',
  noGames: 'No open games. Create one!',
  gamesFailed: 'Could not load games',
  by: name => `by ${name}`,
  playersOf: n => `${n}/5 players`,
  open: 'Open',
  inProgress: 'In progress',
  join: 'Join',
  watch: 'Watch',
  full: 'Full',
  leaveFirst: 'Leave your current game first',
  moreFor: name => `More for ${name}`,            // NEW (screen readers only)
  end: 'End',
  testGame: 'Test',
  testMode: 'Test mode',
  testModeHint: 'Test bots auto-fill seats. You can see all hands and play for test bots. Max 1 active at a time.',

  // Sign in
  auth: {
    name: 'Sheepshead',
    signInTitle: 'Sign in to play', createTitle: 'Create an account',
    username: 'Username', password: 'Password', confirmPassword: 'Confirm password',
    usernameHint: 'Letters, numbers, _ and - only.',
    signIn: 'Sign in', create: 'Create account',
    noAccount: 'No account?', createOne: 'Create one', haveAccount: 'Already have an account?',
    mismatch: 'Passwords do not match.',
  },

  // Site admin
  site: {
    panel: 'Admin Panel', settings: 'Settings', accounts: 'Account Management',
    accountsHint: 'View, edit, and delete user accounts.', backToPanel: 'Back to admin panel',
    limit: 'Max active games', limitRange: 'Must be a number between 1 and 100.',
    limitHint: 'Admins can always create games regardless of this limit.',
    edit: 'Edit', save: 'Save', delete: 'Delete', you: 'you', testBot: 'Test Bot', newPassword: 'New password',
    created: 'Created', id: 'ID', sortBy: 'Sort by', reverse: 'Reverse order',   // NEW (sort by, reverse)
    notSelf: 'You cannot delete your own account', removesAccess: 'Removes your access',
    wholeNumber: 'Lifetime score must be an integer.',
  },

  // Options
  options: {
    no_pick_variant: 'When everyone passes',
    reveal_partner: 'Show who the partner is once revealed',
    double_on_bump: 'Double on the bump',
    johnny_blitz: 'Johnny Blitz',
    misdeal: 'Misdeal',
    brent_rule: 'Brent rule',
  },
  variants: { doublers: 'Doublers', leasters: 'Leasters', schwanzers: 'Schwanzers' },
  describe: {
    doublers: 'The stakes double and a new hand is dealt.',
    leasters: 'Everyone plays for themselves and the fewest points wins.',
    schwanzers: 'No cards are played. The hand with the most Schwanzer points loses.',
    reveal_partner: 'Everyone sees who the partner is once the called card is played.',
    double_on_bump: "If the picker's team loses, the stakes double.",
    johnny_blitz: 'Three or more Jacks in your dealt hand let you blitz.',
    misdeal: 'A hand with no face, no ace, no trump, no points is dealt again.',
    brent_rule: "If the picker's team takes no tricks, only the picker pays.",
  },
  basics: 'Basics',
  houseRules: 'House rules',
  changed: n => `${n} changed`,
  resetDefaults: 'Reset to defaults',
  readRule: name => `Learn more about ${name}`,         // NEW (screen readers only)
  learnMore: 'Learn more',                        // NEW
  yes: 'Yes',
  no: 'No',
  on: 'On',
  off: 'Off',
  rules: 'Rules',
  // The rules text itself is in rules/rulesText.js.
  rulesPage: {                                    // NEW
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
  },
}
