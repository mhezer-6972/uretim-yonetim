import assert from "node:assert/strict";
import test from "node:test";
import { CreateQualityControlPlanBody } from "@workspace/api-zod";

const validPlan = {
  name: "Mamul final kontrol planı",
  stage: "final",
  stockCardId: "19d95c4b-8215-48f0-b2cb-5fc7f4bb3c21",
  revision: "A",
  sampleSize: 5,
  details: {
    productionPhase: "serial",
    planNumber: "KP-1001",
    companyName: "Örnek Firma",
    partRevision: "B",
    originalDate: "2026-10-19",
    revisionDate: null,
    responsibleName: "Kalite Sorumlusu",
    responsibleContact: null,
    approvedBy: null,
    approvedByContact: null,
    approvalDate: null,
  },
  criteria: [{
    name: "Dış çap",
    method: "measurement",
    unit: "mm",
    targetValue: "15",
    lowerLimit: 14,
    upperLimit: 16,
    required: true,
    processNumber: "4",
    processName: "Plastik enjeksiyon",
    machineEquipment: "Enjeksiyon presi No 03",
    characteristicNumber: "12",
    characteristicType: "product",
    specialCharacteristicClass: null,
    specificationTolerance: "15 ± 1 mm",
    evaluationTechnique: "Mastar #12",
    sampleQuantity: 3,
    sampleFrequency: "Her vardiyada",
    controlMethod: "İlk parça onayı",
    reactionPlan: "Üretimi durdur ve uygunsuz parçaları ayır.",
  }],
};

test("a detailed control plan requires one specific stock card and accepts plan metadata", () => {
  const parsed = CreateQualityControlPlanBody.safeParse(validPlan);

  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.equal(parsed.data.stockCardId, validPlan.stockCardId);
  assert.equal(parsed.data.details.productionPhase, "serial");
  assert.ok(parsed.data.details.originalDate instanceof Date);
  assert.equal(parsed.data.criteria[0]?.reactionPlan, "Üretimi durdur ve uygunsuz parçaları ayır.");
});

test("a control plan cannot be created with the former all-products scope", () => {
  const parsed = CreateQualityControlPlanBody.safeParse({
    ...validPlan,
    stockCardId: null,
  });

  assert.equal(parsed.success, false);
});
