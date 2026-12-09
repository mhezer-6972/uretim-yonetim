import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chooseShipmentBarcodeScan,
  extractCartonBarcode,
  isCartonBarcode,
  shipmentScannerFocusTarget,
} from '../src/pages/shipment-barcode-scanning.ts';

const cartonId = '7effee3c-2309-44cd-8c0c-251dda42641d';

test('camera selection prefers a carton UUID over an order barcode', () => {
  assert.equal(
    chooseShipmentBarcodeScan(
      ['20261001-0002', cartonId, cartonId],
      ['FARO.01.003-B'],
    ),
    cartonId,
  );
});

test('camera selection still accepts a recognized stock-card barcode', () => {
  assert.equal(
    chooseShipmentBarcodeScan(
      ['UNRELATED-ORDER-CODE', 'FARO.01.003-B'],
      ['faro.01.003-b'],
    ),
    'FARO.01.003-B',
  );
});

test('camera selection ignores unrelated order codes', () => {
  assert.equal(
    chooseShipmentBarcodeScan(['20261001-0002'], ['FARO.01.003-B']),
    null,
  );
});

test('carton barcodes accept trimmed UUIDs and reject order references', () => {
  assert.equal(isCartonBarcode(` ${cartonId} `), true);
  assert.equal(isCartonBarcode('20261001-0002'), false);
});

test('reader symbology prefixes and suffixes are stripped from carton UUIDs', () => {
  const uppercaseId = cartonId.toUpperCase();
  assert.equal(extractCartonBarcode(`]C0${uppercaseId}\r`), cartonId);
  assert.equal(
    chooseShipmentBarcodeScan([` ]C0${uppercaseId}\r `], []),
    cartonId,
  );
});

test('scanner keyboard substitutions are normalized only when they form a UUID', () => {
  assert.equal(
    extractCartonBarcode('2^1F48BCD*3A4C*41B2*8015*AA62CB24B9ED'),
    '21f48bcd-3a4c-41b2-8015-aa62cb24b9ed',
  );
  assert.equal(extractCartonBarcode('20261001-0002'), null);
  assert.equal(extractCartonBarcode('garbled*input^'), null);
});

test('unrelated scanner text is not treated as a carton UUID', () => {
  assert.equal(extractCartonBarcode('20261001-0002'), null);
});

test('scanner focus returns to the barcode field after a completed package scan', () => {
  assert.equal(shipmentScannerFocusTarget({
    requested: true,
    canScan: true,
    scanPending: false,
    shipmentPending: false,
    cameraOn: false,
    confirmOpen: false,
    quantityStepOpen: false,
  }), 'barcode');
});

test('stock-card barcode focus moves to the package quantity field', () => {
  assert.equal(shipmentScannerFocusTarget({
    requested: true,
    canScan: true,
    scanPending: false,
    shipmentPending: false,
    cameraOn: false,
    confirmOpen: false,
    quantityStepOpen: true,
  }), 'quantity');
});

test('scanner focus waits while scanning, shipment confirmation, or camera is active', () => {
  const readyState = {
    requested: true,
    canScan: true,
    scanPending: false,
    shipmentPending: false,
    cameraOn: false,
    confirmOpen: false,
    quantityStepOpen: false,
  };
  for (const blocked of [
    { scanPending: true },
    { shipmentPending: true },
    { cameraOn: true },
    { confirmOpen: true },
    { canScan: false },
  ]) {
    assert.equal(shipmentScannerFocusTarget({ ...readyState, ...blocked }), null);
  }
});