import { test, expect } from 'vitest';
import { mergeIntervals, subtractIntervals, clipIntervals } from '../src/index.ts';

test('merge joins overlapping and touching, drops empty', () => {
  expect(mergeIntervals([{start:5,end:7},{start:1,end:3},{start:3,end:4},{start:6,end:9},{start:10,end:10}]))
    .toEqual([{start:1,end:4},{start:5,end:9}]);
});
test('subtract splits intervals', () => {
  expect(subtractIntervals([{start:0,end:10}], [{start:2,end:3},{start:5,end:7}]))
    .toEqual([{start:0,end:2},{start:3,end:5},{start:7,end:10}]);
});
test('subtract with nothing to remove returns merged input', () => {
  expect(subtractIntervals([{start:0,end:2},{start:1,end:4}], [])).toEqual([{start:0,end:4}]);
});
test('clip trims to range and drops outside', () => {
  expect(clipIntervals([{start:-5,end:2},{start:8,end:20},{start:30,end:40}], {start:0,end:10}))
    .toEqual([{start:0,end:2},{start:8,end:10}]);
});
