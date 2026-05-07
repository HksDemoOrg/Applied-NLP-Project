# Failure-tracking patch (drop-in for v0.7 production)

Two files. Both are drop-in replacements for the production v0.7 (already
includes sparse-mode toggle from the prior chat).

## What changed

### `plugin-memory.js`

Added one method, `extractPluginFromError`:

```js
extractPluginFromError(errMsg) {
  const m = errMsg.match(/^\[([^\]]+)\]/);
  return m ? m[1] : null;
},
```

Sits next to `harvestSchemaFromError` (which is unchanged). Lets callers
get the plugin name from an error even when there's no schema list to
harvest (i.e. sparse mode).

### `llm.js`

Both `processFunctionalCmd` and `processSubjectiveCmd`. The block that
records a failed param now uses `extractPluginFromError` as a fallback
when `harvestSchemaFromError` returned null:

```diff
  attemptRec.error = result.error;
  const harvested = pluginMemory.harvestSchemaFromError(result.error);
  if (harvested) attemptRec.discovered = harvested;
  const badParamMatch = result.error.match(/Unknown parameter '([^']+)'/);
- if (badParamMatch && harvested) {
-   pluginMemory.recordFailure(harvested.plugin, badParamMatch[1], 'not a valid parameter');
+ if (badParamMatch) {
+   const pluginName = harvested?.plugin || pluginMemory.extractPluginFromError(result.error);
+   if (pluginName) {
+     pluginMemory.recordFailure(pluginName, badParamMatch[1], 'not a valid parameter');
+   }
  }
```

## Why

Before the patch, sparse mode silently dropped failure tracking — even though
the error still carried `[ValhallaRoom]`, `recordFailure` only fired when
`harvested` (the schema-list extraction) was truthy. So plugin memory in
sparse mode only learned from successes.

After the patch, plugin memory in sparse mode records both successes and
rejected params. Aligns with how Wang et al. STE uses negative trajectories,
and strengthens the predicted memory contribution in the ablation
(condition 4 vs 3).

## Behavior in verbose mode is unchanged

When `harvested` is non-null, `harvested?.plugin` short-circuits the fallback
and the original code path runs. No regression.
