// Test worker that allocates until V8 hits the heap limit the pool set.
const keep = [];
for (;;) keep.push(new Array(1e5).fill({ x: keep.length }));
