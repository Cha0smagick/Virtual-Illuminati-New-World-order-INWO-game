'use strict';

const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const tests = [
  'test_p0_invariants.js',
  'test_engine.js',
  'test_ai_vs_ai.js',
  'test_appflow.js',
  'test_flow.js',
  'test_respond.js',
  'test_ui.js',
  'test_hand_peek.js',
  'test_fase2_rules.js',
  'test_fase3_windows.js',
  'test_l71_cancels.js',
  'test_l72_immunity.js',
  'test_l73_paranoids.js',
  'test_l74_moonbase.js',
  'test_i18n_logrules.js',
  'test_fase4_cards.js',
  'test_card_research_manifest.js',
  'test_card_data_integrity.js',
  'test_fase1_rules.js'
];
const failed = [];

for (const file of tests) {
  const absolute = path.join(root, file);
  console.log('\n=== ' + file + ' ===');
  const result = spawnSync(process.execPath, [absolute], {
    cwd: root,
    encoding: 'utf8',
    timeout: 480000,
    windowsHide: true
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    failed.push(file + ': ' + result.error.message);
  } else if (result.status !== 0) {
    failed.push(file + ': exit ' + result.status);
  }
}

if (failed.length) {
  console.error('\nTEST FAILURES:\n- ' + failed.join('\n- '));
  process.exitCode = 1;
} else {
  console.log('\nALL TESTS PASSED (' + tests.length + ')');
}
