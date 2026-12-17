import { runOrdersDemo } from './scenario.js';

const form = document.querySelector('#controls');
const result = document.querySelector('#result');
const fromVersion = document.querySelector('#from-version');
const toVersion = document.querySelector('#to-version');

function updateVersionOptions() {
  for (const option of toVersion.options) {
    option.disabled = Number(option.value) <= Number(fromVersion.value);
  }
  if (toVersion.selectedOptions[0]?.disabled) toVersion.value = '3';
}

fromVersion.addEventListener('change', updateVersionOptions);
updateVersionOptions();

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  result.replaceChildren(document.createTextNode('Ejecutando…'));
  try {
    const selectedScenario = document.querySelector('#scenario').value;
    const report = await runOrdersDemo(indexedDB, {
      broken: selectedScenario === 'broken',
      abortMigration: selectedScenario === 'aborted',
      expectedMigrationFailure: selectedScenario === 'aborted',
      verifyIdempotent: document.querySelector('#idempotent').checked,
      fromVersion: Number(fromVersion.value),
      toVersion: Number(toVersion.value),
      seed: Number(document.querySelector('#seed').value)
    });
    const status = document.createElement('p');
    status.className = `status ${report.passed ? 'pass' : 'fail'}`;
    status.textContent = `${report.passed ? 'Prueba aprobada' : 'Prueba fallida'} · ${report.before.length} antes · ${report.after.length} después`;
    const details = document.createElement('pre');
    details.textContent = JSON.stringify(report, null, 2);
    result.replaceChildren(status, details);
  } catch (error) {
    const status = document.createElement('p');
    status.className = 'status fail';
    status.textContent = `Error de ejecución: ${error.message}`;
    result.replaceChildren(status);
  } finally {
    button.disabled = false;
  }
});
