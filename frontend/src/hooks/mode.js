// Opened from the app, the page works with your saved lectures. With ?demo in the address, or on the
// development server, it shows sample lectures and a simulated recorder instead, and touches nothing
// that's saved. Each mode has the same three hooks.
import * as demoLibrary from './demo/useLibrary.js';
import * as demoPlayer from './demo/usePlayer.js';
import * as demoRecorder from './demo/useRecorder.js';
import * as library from './real/useLibrary.js';
import * as player from './real/usePlayer.js';
import * as recorder from './real/useRecorder.js';

export const isDemo = import.meta.env.DEV || new URLSearchParams(window.location.search).has('demo');
export const { useLibrary } = isDemo ? demoLibrary : library;
export const { usePlayer } = isDemo ? demoPlayer : player;
export const { useRecorder } = isDemo ? demoRecorder : recorder;
