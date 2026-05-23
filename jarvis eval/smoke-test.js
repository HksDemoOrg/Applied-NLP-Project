// smoke-test.js — verify the loader works without making any LLM calls
const { buildContext } = require('./eval-loader');
const path = require('path');

console.log('Testing eval bundle loads...');

const handles = buildContext({
  srcDir: path.join(__dirname, '..', 'frontend'),
  discoveryMode: 'verbose',
  memoryEnabled: true,
});

console.log('Handles exposed:', Object.keys(handles));
console.log('STE_DISCOVERY_MODE:', handles.STE_DISCOVERY_MODE);
console.log('projectState.bpm:', handles.projectState.bpm);
console.log('classify "set bpm to 120":', handles.classifyCommand('set bpm to 120'));
console.log('classify "make kick darker":', handles.classifyCommand('make kick darker'));

// Try a synthetic execution path: simulate the LLM returning a known-good code
// string and run it through executeCode directly. This avoids burning Gemini.
console.log('\nTesting executeCode path...');
const ok = handles.executeCode("pluginSetParam('kick', 'reverb', 'Mix', 30);");
console.log('Mix=30 result:', ok);
console.log('memory after success:', JSON.stringify(handles.pluginMemory.data, null, 2));

const fail = handles.executeCode("pluginSetParam('kick', 'reverb', 'WrongName', 50);");
console.log('WrongName result:', fail);

// Verify sparse mode failure tracking (the fix we just applied)
console.log('\nTesting sparse-mode failure tracking (the patch)...');
handles._resetState();
handles.setDiscoveryMode('sparse');
const sparseFail = handles.executeCode("pluginSetParam('snare', 'compressor', 'NotARealParam', 5);");
console.log('Sparse failure error:', sparseFail.error);
// Simulate what llm.js does after a failure
const errMsg = sparseFail.error;
const harvested = handles.pluginMemory.harvestSchemaFromError(errMsg);
const badParamMatch = errMsg.match(/Unknown parameter '([^']+)'/);
const pluginName = harvested?.plugin || handles.pluginMemory.extractPluginFromError(errMsg);
console.log('Harvested (should be null in sparse):', harvested);
console.log('Plugin extracted:', pluginName);
console.log('Bad param matched:', badParamMatch?.[1]);
if (pluginName && badParamMatch) {
  handles.pluginMemory.recordFailure(pluginName, badParamMatch[1], 'test');
}
console.log('memory after sparse failure:', JSON.stringify(handles.pluginMemory.data, null, 2));
