import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  hourlyWageSettingsTable,
  mrpRunsTable,
  ordersTable,
  productionShiftsTable,
  productionStationsTable,
  mrpRecipeComponentsTable,
  mrpRecipeOperationsTable,
  mrpRecipesTable,
  stockCardsTable,
  stockMovementsTable,
  stationCapacitiesTable,
  warehousesTable,
  workOrdersTable,
} from "@workspace/db";
import {
  materialKey,
  reservedNeedsForRuns,
  shortageAfterReservations,
  stockCardMaterialKey,
} from "./mrp-reservations";
import { availableStockByCard } from "./mrp-stock-availability";
import {
  calculateOperationLaborCost,
  DEFAULT_MONTHLY_GROSS_WAGE,
  operationHourlyRate,
  roundCurrency,
  WAGE_RATE_MULTIPLIERS,
  type WageRateType,
} from "./hourly-wage";

export type MrpRequestInput = {
  orderIds: string[];
  planningStart: string | Date;
  planningEnd: string | Date;
};

export type MrpPreviewResult = {
  planningStart: string;
  planningEnd: string;
  readyToRun: boolean;
  blockingIssues: string[];
  orders: Array<{
    orderId: string;
    orderNumber: string;
    productName: string;
    quantity: number;
  }>;
  materials: Array<{
    materialName: string;
    unit: string;
    requiredQuantity: number;
    reservedQuantity: number;
    onHandQuantity: number | null;
    shortageQuantity: number | null;
    plannedSupplyQuantity: number;
    stockCardId: string | null;
    stockCode: string | null;
  }>;
  workOrderSuggestions: Array<{
    id: string;
    recipeId: string;
    stockCardId: string;
    productName: string;
    unit: string;
    requiredQuantity: number;
    reservedQuantity: number;
    onHandQuantity: number | null;
    plannedSupplyQuantity: number;
    shortageQuantity: number | null;
    workOrderQuantity: number;
    workOrderId: string | null;
    workOrderNumber: string | null;
  }>;
  capacities: Array<{
    stationId: string;
    stationName: string;
    requiredMinutes: number;
    reservedMinutes: number;
    availableMinutes: number | null;
    shortageMinutes: number | null;
  }>;
  laborCost: number;
  laborCostDetails: Array<{
    orderId: string;
    orderNumber: string;
    productName: string;
    operationName: string;
    stationName: string;
    plannedMinutes: number;
    wageRateType: WageRateType;
    hourlyRate: number;
    multiplier: number;
    laborCost: number;
  }>;
};

function dateOnly(value: string | Date): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR");
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function daysInRange(start: string, end: string): string[] {
  const days: string[] = [];
  const cursor = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);
  if (!Number.isFinite(cursor.getTime()) || !Number.isFinite(last.getTime())) return days;
  while (cursor <= last && days.length < 3_660) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const weekdayByIndex = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const activeDemandStatuses = new Set(["new", "planned", "in_progress"]);

export async function calculateMrp(
  ownerId: string,
  input: MrpRequestInput,
  reader: Pick<typeof db, "select"> = db,
): Promise<MrpPreviewResult> {
  const planningStart = dateOnly(input.planningStart);
  const planningEnd = dateOnly(input.planningEnd);
  const blockingIssues: string[] = [];
  const dayRange = daysInRange(planningStart, planningEnd);
  if (!dayRange.length || planningStart > planningEnd) {
    blockingIssues.push("Planlama bitiş tarihi başlangıç tarihinden önce olamaz.");
  }
  if (dayRange.length >= 3_660) {
    blockingIssues.push("Planlama aralığı 10 yıldan kısa olmalıdır.");
  }

  const orders = await reader
    .select()
    .from(ordersTable)
    .where(
      and(
        eq(ordersTable.ownerId, ownerId),
        inArray(ordersTable.id, input.orderIds),
      ),
    );
  const savedRuns = await reader
    .select({
      orderIds: mrpRunsTable.orderIds,
      planningStart: mrpRunsTable.planningStart,
      planningEnd: mrpRunsTable.planningEnd,
      result: mrpRunsTable.result,
    })
    .from(mrpRunsTable)
    .where(eq(mrpRunsTable.ownerId, ownerId));
  const previouslyPlanned = new Set(savedRuns.flatMap((run) => run.orderIds));
  const previousOrderIds = [...previouslyPlanned];
  const previousOrders = previousOrderIds.length
    ? await reader
        .select({ id: ordersTable.id, status: ordersTable.status })
        .from(ordersTable)
        .where(and(
          eq(ordersTable.ownerId, ownerId),
          inArray(ordersTable.id, previousOrderIds),
        ))
    : [];
  const activeSavedOrderIds = new Set(
    previousOrders
      .filter((order) => activeDemandStatuses.has(order.status))
      .map((order) => order.id),
  );
  const reservations = reservedNeedsForRuns(savedRuns, activeSavedOrderIds, {
    planningStart,
    planningEnd,
  });
  if (orders.length !== input.orderIds.length) {
    blockingIssues.push("Seçilen siparişlerden bazıları bulunamadı veya bu hesaba ait değil.");
  }
  for (const order of orders) {
    if (previouslyPlanned.has(order.id)) {
      blockingIssues.push(
        `${order.orderNumber}: bu sipariş için MRP daha önce çalıştırılmış; yeniden çalıştırılamaz.`,
      );
    }
    if (!activeDemandStatuses.has(order.status)) {
      blockingIssues.push(
        `${order.orderNumber}: ${order.status.replaceAll("_", " ")} durumundaki sipariş planlanamaz.`,
      );
    }
  }

  const recipes = await reader
    .select()
    .from(mrpRecipesTable)
    .where(eq(mrpRecipesTable.ownerId, ownerId));
  const recipeByProduct = new Map(
    recipes.map((recipe) => [normalized(recipe.productName), recipe]),
  );
  const recipeByStockCard = new Map(
    recipes
      .filter((recipe) => recipe.stockCardId)
      .map((recipe) => [recipe.stockCardId!, recipe]),
  );
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const recipeForOrder = new Map<string, (typeof recipes)[number]>();
  for (const order of orders) {
    const recipe =
      (order.stockCardId ? recipeByStockCard.get(order.stockCardId) : undefined) ??
      recipeByProduct.get(normalized(order.productName));
    if (!recipe) {
      blockingIssues.push(`${order.productName} için ürün reçetesi tanımlanmamış.`);
    } else {
      recipeForOrder.set(order.id, recipe);
    }
  }

  const recipeIds = recipes.map((recipe) => recipe.id);
  const [
    components,
    operations,
    stations,
    shifts,
    capacities,
    warehouses,
    stockCards,
    workOrders,
  ] = await Promise.all([
      recipeIds.length
        ? reader
            .select()
            .from(mrpRecipeComponentsTable)
            .where(inArray(mrpRecipeComponentsTable.recipeId, recipeIds))
        : Promise.resolve([]),
      recipeIds.length
        ? reader
            .select()
            .from(mrpRecipeOperationsTable)
            .where(inArray(mrpRecipeOperationsTable.recipeId, recipeIds))
        : Promise.resolve([]),
      reader
        .select()
        .from(productionStationsTable)
        .where(eq(productionStationsTable.ownerId, ownerId)),
      reader
        .select()
        .from(productionShiftsTable)
        .where(eq(productionShiftsTable.ownerId, ownerId)),
      reader
        .select()
        .from(stationCapacitiesTable)
        .where(eq(stationCapacitiesTable.ownerId, ownerId)),
      reader
        .select()
        .from(warehousesTable)
        .where(eq(warehousesTable.ownerId, ownerId)),
      reader
        .select()
        .from(stockCardsTable)
        .where(eq(stockCardsTable.ownerId, ownerId)),
      reader
        .select({
          stockCardId: workOrdersTable.stockCardId,
          quantity: workOrdersTable.quantity,
          status: workOrdersTable.status,
          dueDate: workOrdersTable.dueDate,
          plannedStart: workOrdersTable.plannedStart,
        })
        .from(workOrdersTable)
        .where(eq(workOrdersTable.ownerId, ownerId)),
    ]);
  const trackedStockCardIds = [
    ...new Set([
      ...recipes.flatMap((recipe) => recipe.stockCardId ? [recipe.stockCardId] : []),
      ...components.flatMap((component) => component.stockCardId ? [component.stockCardId] : []),
    ]),
  ];
  const movementRows = trackedStockCardIds.length
    ? await reader
        .select({
          stockCardId: stockMovementsTable.stockCardId,
          movementType: stockMovementsTable.movementType,
          warehouseId: stockMovementsTable.warehouseId,
          targetWarehouseId: stockMovementsTable.targetWarehouseId,
          quantity: stockMovementsTable.quantity,
        })
        .from(stockMovementsTable)
        .where(and(
          eq(stockMovementsTable.ownerId, ownerId),
          inArray(stockMovementsTable.stockCardId, trackedStockCardIds),
        ))
    : [];
  const availableByStockCard = availableStockByCard(
    movementRows,
    new Set(warehouses.filter((warehouse) => warehouse.type === "normal").map((warehouse) => warehouse.id)),
  );
  const [wageSettings] = await reader
    .select({
      monthlyGrossWage: hourlyWageSettingsTable.monthlyGrossWage,
    })
    .from(hourlyWageSettingsTable)
    .where(eq(hourlyWageSettingsTable.ownerId, ownerId))
    .limit(1);
  const monthlyGrossWage =
    wageSettings?.monthlyGrossWage ?? DEFAULT_MONTHLY_GROSS_WAGE;

  const stationById = new Map(stations.map((station) => [station.id, station]));
  const shiftById = new Map(shifts.map((shift) => [shift.id, shift]));
  const componentByRecipe = new Map<string, typeof components>();
  const operationByRecipe = new Map<string, typeof operations>();
  for (const component of components) {
    const list = componentByRecipe.get(component.recipeId) ?? [];
    list.push(component);
    componentByRecipe.set(component.recipeId, list);
  }
  for (const operation of operations) {
    const list = operationByRecipe.get(operation.recipeId) ?? [];
    list.push(operation);
    operationByRecipe.set(operation.recipeId, list);
  }

  const materialNeeds = new Map<
    string,
    {
      stockCardId: string | null;
      materialName: string;
      unit: string;
      requiredQuantity: number;
      plannedSupplyQuantity: number;
    }
  >();
  const addMaterialNeed = (
    stockCardId: string | null,
    materialName: string,
    unit: string,
    quantity: number,
    plannedSupplyQuantity = 0,
  ) => {
    const key = stockCardId
      ? stockCardMaterialKey(stockCardId)
      : materialKey(materialName, unit);
    const entry = materialNeeds.get(key) ?? {
      stockCardId,
      materialName,
      unit,
      requiredQuantity: 0,
      plannedSupplyQuantity: 0,
    };
    entry.requiredQuantity += quantity;
    entry.plannedSupplyQuantity = Math.max(
      entry.plannedSupplyQuantity,
      plannedSupplyQuantity,
    );
    materialNeeds.set(key, entry);
  };
  const stationNeeds = new Map<string, number>();
  const laborCostDetails: MrpPreviewResult["laborCostDetails"] = [];
  const stockCardById = new Map(stockCards.map((card) => [card.id, card]));
  const reservedForStockCard = (stockCardId: string, name: string, unit: string) =>
    (reservations.materials.get(stockCardMaterialKey(stockCardId)) ?? 0) +
    (reservations.materials.get(materialKey(name, unit)) ?? 0);
  const workOrderSupplyByCard = new Map<string, number>();
  for (const workOrder of workOrders) {
    if (
      !workOrder.stockCardId ||
      !["planned", "in_progress"].includes(workOrder.status) ||
      workOrder.plannedStart > planningEnd ||
      workOrder.dueDate > planningEnd
    ) continue;
    workOrderSupplyByCard.set(
      workOrder.stockCardId,
      (workOrderSupplyByCard.get(workOrder.stockCardId) ?? 0) +
        workOrder.quantity,
    );
  }

  const rootOrdersByRecipe = new Map<string, typeof orders>();
  const rootQuantityByRecipe = new Map<string, number>();
  const sourceOrderIdsByRecipe = new Map<string, Set<string>>();
  const orderById = new Map(orders.map((order) => [order.id, order]));
  for (const order of orders) {
    const recipe = recipeForOrder.get(order.id);
    if (!recipe) continue;
    const recipeOrders = rootOrdersByRecipe.get(recipe.id) ?? [];
    recipeOrders.push(order);
    rootOrdersByRecipe.set(recipe.id, recipeOrders);
    rootQuantityByRecipe.set(
      recipe.id,
      (rootQuantityByRecipe.get(recipe.id) ?? 0) + order.quantity,
    );
    const sourceIds = sourceOrderIdsByRecipe.get(recipe.id) ?? new Set<string>();
    sourceIds.add(order.id);
    sourceOrderIdsByRecipe.set(recipe.id, sourceIds);
  }

  const topologicalRecipeIds: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visitRecipe = (recipeId: string): void => {
    if (visiting.has(recipeId)) {
      const recipe = recipeById.get(recipeId);
      blockingIssues.push(
        `${recipe?.productName ?? "Ürün"} yarı mamül reçete bağlantılarında döngü var.`,
      );
      return;
    }
    if (visited.has(recipeId)) return;
    visiting.add(recipeId);
    for (const component of componentByRecipe.get(recipeId) ?? []) {
      if (component.subassemblyRecipeId && recipeById.has(component.subassemblyRecipeId)) {
        visitRecipe(component.subassemblyRecipeId);
      }
    }
    visiting.delete(recipeId);
    visited.add(recipeId);
    topologicalRecipeIds.push(recipeId);
  };
  for (const recipe of recipeForOrder.values()) visitRecipe(recipe.id);
  topologicalRecipeIds.reverse();

  const childRequiredByRecipe = new Map<string, number>();
  const workOrderSuggestions: MrpPreviewResult["workOrderSuggestions"] = [];

  const addRecipeOperations = (
    recipe: (typeof recipes)[number],
    quantity: number,
    sourceOrder: (typeof orders)[number] | undefined,
  ) => {
    if (quantity <= 0) return;
    const recipeOperations = operationByRecipe.get(recipe.id) ?? [];
    if (!recipeOperations.length) {
      blockingIssues.push(`${recipe.productName} reçetesinde operasyon adımı yok.`);
      return;
    }
    for (const operation of recipeOperations) {
      const station = stationById.get(operation.stationId);
      if (!station || !station.active) {
        blockingIssues.push(
          `${recipe.productName} reçetesindeki "${operation.name}" operasyonu için aktif istasyon bulunamadı.`,
        );
        continue;
      }
      const minutes = operation.setupMinutes + operation.runMinutesPerUnit * quantity;
      stationNeeds.set(station.id, (stationNeeds.get(station.id) ?? 0) + minutes);
      const wageRateType = operation.wageRateType as WageRateType;
      laborCostDetails.push({
        orderId: sourceOrder?.id ?? "",
        orderNumber: sourceOrder?.orderNumber ?? "MRP yarı mamül",
        productName: recipe.productName,
        operationName: operation.name,
        stationName: station.name,
        plannedMinutes: roundQuantity(minutes),
        wageRateType,
        hourlyRate: roundCurrency(
          operationHourlyRate(monthlyGrossWage, wageRateType),
        ),
        multiplier: WAGE_RATE_MULTIPLIERS[wageRateType],
        laborCost: calculateOperationLaborCost(
          monthlyGrossWage,
          minutes,
          wageRateType,
        ),
      });
    }
  };

  for (const recipeId of topologicalRecipeIds) {
    const recipe = recipeById.get(recipeId);
    if (!recipe) continue;
    const rootOrders = rootOrdersByRecipe.get(recipeId) ?? [];
    const rootQuantity = rootQuantityByRecipe.get(recipeId) ?? 0;
    const childRequired = childRequiredByRecipe.get(recipeId) ?? 0;
    let childProductionQuantity = 0;
    let sourceOrder: (typeof orders)[number] | undefined = rootOrders[0];

    if (childRequired > 0) {
      const stockCard = recipe.stockCardId
        ? stockCardById.get(recipe.stockCardId)
        : undefined;
      if (!stockCard) {
        blockingIssues.push(
          `${recipe.productName} yarı mamülü için hesabınıza ait bir stok kartı bağlayın.`,
        );
      } else {
        const onHandQuantity = availableByStockCard.get(stockCard.id) ?? 0;
        const reservedQuantity = reservedForStockCard(
          stockCard.id,
          recipe.productName,
          stockCard.mainUnit,
        );
        const plannedSupplyQuantity = workOrderSupplyByCard.get(stockCard.id) ?? 0;
        const shortageQuantity = roundQuantity(shortageAfterReservations(
          childRequired,
          reservedQuantity,
          onHandQuantity + plannedSupplyQuantity,
        ));
        addMaterialNeed(
          stockCard.id,
          recipe.productName,
          stockCard.mainUnit,
          childRequired,
          plannedSupplyQuantity,
        );
        workOrderSuggestions.push({
          id: recipe.id,
          recipeId: recipe.id,
          stockCardId: stockCard.id,
          productName: recipe.productName,
          unit: stockCard.mainUnit,
          requiredQuantity: roundQuantity(childRequired),
          reservedQuantity: roundQuantity(reservedQuantity),
          onHandQuantity,
          plannedSupplyQuantity: roundQuantity(plannedSupplyQuantity),
          shortageQuantity,
          workOrderQuantity: Math.ceil(shortageQuantity),
          workOrderId: null,
          workOrderNumber: null,
        });
        childProductionQuantity = Math.ceil(shortageQuantity);
      }
    }

    const inheritedOrderIds = sourceOrderIdsByRecipe.get(recipeId) ?? new Set<string>();
    if (!sourceOrder) {
      sourceOrder = [...inheritedOrderIds]
        .map((id) => orderById.get(id))
        .find((order) => order !== undefined);
    }
    for (const order of rootOrders) {
      addRecipeOperations(recipe, order.quantity, order);
    }
    if (childProductionQuantity > 0) {
      addRecipeOperations(recipe, childProductionQuantity, sourceOrder);
    }

    const produceQuantity = rootQuantity + childProductionQuantity;
    if (produceQuantity <= 0) continue;
    const recipeComponents = componentByRecipe.get(recipeId) ?? [];
    if (!recipeComponents.length) {
      blockingIssues.push(`${recipe.productName} reçetesinde malzeme bileşeni yok.`);
    }
    for (const component of recipeComponents) {
      const quantity =
        produceQuantity *
        component.quantityPerUnit *
        (1 + component.scrapPercent / 100);
      if (!component.subassemblyRecipeId) {
        const materialCard = component.stockCardId
          ? stockCardById.get(component.stockCardId)
          : undefined;
        if (!materialCard) {
          blockingIssues.push(
            `${recipe.productName} reçetesindeki "${component.materialName}" malzemesini stok kartına eşleştirin.`,
          );
          addMaterialNeed(null, component.materialName, component.unit, quantity);
          continue;
        }
        if (
          normalized(component.materialName) !== normalized(materialCard.name) ||
          normalized(component.unit) !== normalized(materialCard.mainUnit)
        ) {
          blockingIssues.push(
            `${recipe.productName} reçetesindeki "${component.materialName}" adı ve birimi bağlı stok kartıyla eşleşmiyor.`,
          );
          addMaterialNeed(null, component.materialName, component.unit, quantity);
          continue;
        }
        addMaterialNeed(materialCard.id, component.materialName, component.unit, quantity);
        continue;
      }

      const childRecipe = recipeById.get(component.subassemblyRecipeId);
      const childCard = childRecipe?.stockCardId
        ? stockCardById.get(childRecipe.stockCardId)
        : undefined;
      if (!childRecipe || !childCard) {
        blockingIssues.push(
          `${component.materialName} için geçerli bir alt MRP reçetesi ve stok kartı eşleştirmesi gerekli.`,
        );
        addMaterialNeed(null, component.materialName, component.unit, quantity);
        continue;
      }
      if (
        normalized(component.materialName) !== normalized(childRecipe.productName) ||
        normalized(component.unit) !== normalized(childCard.mainUnit)
      ) {
        blockingIssues.push(
          `${recipe.productName} reçetesindeki "${component.materialName}" yarı mamül adı ve birimi, bağlı reçete/stok kartıyla eşleşmiyor.`,
        );
      }
      childRequiredByRecipe.set(
        childRecipe.id,
        (childRequiredByRecipe.get(childRecipe.id) ?? 0) + quantity,
      );
      const childSourceIds =
        sourceOrderIdsByRecipe.get(childRecipe.id) ?? new Set<string>();
      for (const id of inheritedOrderIds) childSourceIds.add(id);
      sourceOrderIdsByRecipe.set(childRecipe.id, childSourceIds);
    }
  }

  const materialResults = [...materialNeeds.entries()].map(([key, need]) => {
    const stockCard = need.stockCardId
      ? stockCardById.get(need.stockCardId)
      : undefined;
    if (need.stockCardId && !stockCard) {
      blockingIssues.push(
        `${need.materialName} malzemesinin bağlı stok kartı bulunamadı.`,
      );
    }
    const onHandQuantity = stockCard
      ? availableByStockCard.get(stockCard.id) ?? 0
      : null;
    const requiredQuantity = roundQuantity(need.requiredQuantity);
    const reservedQuantity = roundQuantity(
      stockCard
        ? reservedForStockCard(stockCard.id, need.materialName, need.unit)
        : reservations.materials.get(key) ?? 0,
    );
    const plannedSupplyQuantity = roundQuantity(need.plannedSupplyQuantity);
    return {
      materialName: need.materialName,
      unit: need.unit,
      requiredQuantity,
      reservedQuantity,
      onHandQuantity,
      plannedSupplyQuantity,
      stockCardId: stockCard?.id ?? null,
      stockCode: stockCard?.code ?? null,
      shortageQuantity:
        onHandQuantity === null
          ? null
          : roundQuantity(shortageAfterReservations(
              requiredQuantity,
              reservedQuantity,
                onHandQuantity + plannedSupplyQuantity,
            )),
    };
  });

  const capacityResults = [...stationNeeds.entries()].map(
    ([stationId, required]) => {
      const station = stationById.get(stationId);
      const matchingCapacities = capacities.filter(
        (capacity) => capacity.stationId === stationId,
      );
      if (!matchingCapacities.length) {
        blockingIssues.push(`${station?.name ?? "İstasyon"} için vardiya kapasitesi tanımlanmamış.`);
      }
      let availableMinutes: number | null = matchingCapacities.length ? 0 : null;
      for (const capacity of matchingCapacities) {
        const shift = shiftById.get(capacity.shiftId);
        if (!shift) {
          blockingIssues.push(`${station?.name ?? "İstasyon"} kapasitesine bağlı vardiya bulunamadı.`);
          availableMinutes = null;
          continue;
        }
        const shiftDays = new Set(shift.workingDays);
        if (availableMinutes === null) continue;
        availableMinutes += dayRange.reduce((total, day) => {
          const weekday = weekdayByIndex[new Date(`${day}T00:00:00.000Z`).getUTCDay()];
          return total + (shiftDays.has(weekday) ? capacity.availableMinutesPerDay : 0);
        }, 0);
      }
      const requiredMinutes = roundQuantity(required);
      const reservedMinutes = roundQuantity(reservations.capacities.get(stationId) ?? 0);
      return {
        stationId,
        stationName: station?.name ?? "İstasyon",
        requiredMinutes,
        reservedMinutes,
        availableMinutes,
        shortageMinutes:
          availableMinutes === null
            ? null
            : roundQuantity(shortageAfterReservations(
                requiredMinutes,
                reservedMinutes,
                availableMinutes,
              )),
      };
    },
  );

  return {
    planningStart,
    planningEnd,
    readyToRun: blockingIssues.length === 0,
    blockingIssues: [...new Set(blockingIssues)],
    orders: orders.map((order) => ({
      orderId: order.id,
      orderNumber: order.orderNumber,
      productName: order.productName,
      quantity: order.quantity,
    })),
    materials: materialResults,
    workOrderSuggestions,
    capacities: capacityResults,
    laborCost: roundCurrency(
      laborCostDetails.reduce((total, detail) => total + detail.laborCost, 0),
    ),
    laborCostDetails,
  };
}