// Colours: seven pieces (I O T S Z J L) followed by the ceiling bricks. Unlocked by lifetime score.
// The ball has a colour that no brick in its theme uses.
export const THEMES = [
  {
    id: 'aurora', name: 'Aurora', unlock: 0, accent: '#5ce9ff', ball: '#c8ff1a',
    bricks: ['#1fd6ff', '#ffc21f', '#a04bff', '#2dff8c', '#ff3d6e', '#2f6bff', '#ff7a1f', '#7d8cd6'],
    nebula: ['#0a1550', '#5a1f9e', '#0e8f9c'],
  },
  {
    id: 'ember', name: 'Ember', unlock: 100000, accent: '#ffb35c', ball: '#2dffe6',
    bricks: ['#ffd35c', '#ff8a1f', '#ff4326', '#ffef9e', '#ff2457', '#c22bff', '#ff6a3d', '#a8786c'],
    nebula: ['#2a0716', '#a5301a', '#d98a24'],
  },
  {
    id: 'abyss', name: 'Abyss', unlock: 350000, accent: '#4dffd2', ball: '#ff7a1f',
    bricks: ['#4dffd2', '#d6ff5c', '#2e8bff', '#1fffa0', '#ff5cc8', '#5c5cff', '#3dd2ff', '#4f8f9e'],
    nebula: ['#021a2e', '#04574f', '#1a3fa8'],
  },
  {
    id: 'solar', name: 'White dwarf', unlock: 800000, accent: '#fff2cc', ball: '#ff2ea6',
    bricks: ['#f4f8ff', '#ffe49e', '#b8ccff', '#d9fff0', '#ffc2cf', '#8fb0ff', '#ffd1a3', '#8a90a8'],
    nebula: ['#10131f', '#48506e', '#a08a5c'],
  },
];

export const TRAILS = [
  { id: 'spark', name: 'Spark', unlock: 0 },
  { id: 'comet', name: 'Comet', unlock: 40000 },
  { id: 'prism', name: 'Prism', unlock: 200000 },
];
