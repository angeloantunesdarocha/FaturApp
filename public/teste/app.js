(() => {
  // checks/lib/financial-engine.ts
  var INITIAL_CONSUMPTION = {
    gasoline: 10,
    ethanol: 7
  };
  function finiteNonNegative(value) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  function safeDivide(numerator, denominator) {
    return denominator > 0 ? numerator / denominator : 0;
  }
  function normalizeContext(context = {}) {
    return {
      consumoPerfilKmL: finiteNonNegative(context.consumoPerfilKmL),
      tipoCombustivel: context.tipoCombustivel ?? "gasoline",
      hodometroUltimoTanqueCheio: finiteNonNegative(context.hodometroUltimoTanqueCheio),
      historicoConsumoKmL: (context.historicoConsumoKmL ?? []).map(finiteNonNegative).filter((value) => value > 0),
      ultimoPrecoPorLitro: finiteNonNegative(context.ultimoPrecoPorLitro)
    };
  }
  function resolveConsumption(input, context, kmFinal, litrosAbastecidos) {
    const distanciaEntreTanques = kmFinal - context.hodometroUltimoTanqueCheio;
    const podeCalcularExato = Boolean(input.tanqueCheio) && context.hodometroUltimoTanqueCheio > 0 && distanciaEntreTanques > 0 && litrosAbastecidos > 0;
    if (podeCalcularExato) {
      return {
        consumo: distanciaEntreTanques / litrosAbastecidos,
        modo: "exato_tanque_cheio",
        exato: true
      };
    }
    const consumoInformado = finiteNonNegative(input.consumoPerfilKmL);
    if (consumoInformado > 0) {
      return { consumo: consumoInformado, modo: "media_perfil", exato: false };
    }
    if (context.consumoPerfilKmL > 0) {
      return { consumo: context.consumoPerfilKmL, modo: "media_perfil", exato: false };
    }
    if (context.historicoConsumoKmL.length > 3) {
      const mediaMovel = context.historicoConsumoKmL.reduce((sum, value) => sum + value, 0) / context.historicoConsumoKmL.length;
      return { consumo: mediaMovel, modo: "media_perfil", exato: false };
    }
    const tipo = input.tipoCombustivel ?? context.tipoCombustivel;
    return { consumo: INITIAL_CONSUMPTION[tipo], modo: "estimativa_inicial", exato: false };
  }
  function calculateLaunch(input, rawContext) {
    const context = normalizeContext(rawContext);
    const receitaLiquida = finiteNonNegative(input.receitaLiquida);
    const horasTrabalhadas = finiteNonNegative(input.horasTrabalhadas);
    const kmInicial = finiteNonNegative(input.kmInicial);
    const kmFinal = finiteNonNegative(input.kmFinal);
    const kmRodados = Math.max(0, kmFinal - kmInicial);
    const valorAbastecido = finiteNonNegative(input.valorAbastecido);
    const precoInformado = finiteNonNegative(input.precoPorLitro);
    const litrosAbastecidos = safeDivide(valorAbastecido, precoInformado);
    const { consumo, modo, exato } = resolveConsumption(input, context, kmFinal, litrosAbastecidos);
    const precoAplicado = precoInformado > 0 ? precoInformado : context.ultimoPrecoPorLitro;
    const litrosConsumidos = safeDivide(kmRodados, consumo);
    const custoCombustivelRodagem = litrosConsumidos * precoAplicado;
    const gastoCombustivel = kmRodados <= 0 && valorAbastecido > 0 ? valorAbastecido : custoCombustivelRodagem;
    const manutencao = finiteNonNegative(input.manutencao);
    const extras = finiteNonNegative(input.gastosExtras);
    const custoTotal = gastoCombustivel + manutencao + extras;
    const lucro = receitaLiquida - custoTotal;
    const result = {
      km_rodados: kmRodados,
      horas_trabalhadas: horasTrabalhadas,
      km_por_litro_aplicado: consumo,
      modo_calculo_km_litro: modo,
      litros_consumidos_rodagem: litrosConsumidos,
      gasto_combustivel_rodagem: gastoCombustivel,
      gasto_manutencao: manutencao,
      gastos_extras: extras,
      custo_total_dia: custoTotal,
      lucro_liquido_dia: lucro,
      custo_por_km: safeDivide(custoTotal, kmRodados),
      lucro_por_km: safeDivide(lucro, kmRodados),
      lucro_por_hora: safeDivide(lucro, horasTrabalhadas),
      margem_lucro_percentual: safeDivide(lucro * 100, receitaLiquida)
    };
    const tipoCombustivel = input.tipoCombustivel ?? context.tipoCombustivel;
    const historico = exato ? [...context.historicoConsumoKmL, consumo].slice(-10) : context.historicoConsumoKmL;
    return {
      result,
      context: {
        consumoPerfilKmL: exato ? consumo : finiteNonNegative(input.consumoPerfilKmL) || context.consumoPerfilKmL,
        tipoCombustivel,
        hodometroUltimoTanqueCheio: input.tanqueCheio && kmFinal > 0 ? kmFinal : context.hodometroUltimoTanqueCheio,
        historicoConsumoKmL: historico,
        ultimoPrecoPorLitro: precoInformado > 0 ? precoInformado : context.ultimoPrecoPorLitro
      }
    };
  }
  function recalculateDaySummary(launches, initialContext = {}) {
    let context = normalizeContext(initialContext);
    const calculatedLaunches = [];
    for (const launch2 of launches) {
      const calculated = calculateLaunch(launch2, context);
      calculatedLaunches.push(calculated.result);
      context = calculated.context;
    }
    const latestCalculation = calculatedLaunches.at(-1);
    const consumption = latestCalculation?.km_por_litro_aplicado ?? 0;
    const mode = latestCalculation?.modo_calculo_km_litro ?? "estimativa_inicial";
    const latestPrice = [...launches].reverse().find(
      (launch2) => finiteNonNegative(launch2.valorAbastecido) > 0 && finiteNonNegative(launch2.precoPorLitro) > 0
    )?.precoPorLitro;
    const price = finiteNonNegative(latestPrice) || normalizeContext(initialContext).ultimoPrecoPorLitro;
    const results = calculatedLaunches.map((result, index) => {
      const revenue2 = result.lucro_liquido_dia + result.custo_total_dia;
      const consumedLiters2 = safeDivide(result.km_rodados, consumption);
      const directFuelExpense = result.km_rodados <= 0 ? finiteNonNegative(launches[index]?.valorAbastecido) : 0;
      const fuelCost2 = directFuelExpense > 0 ? directFuelExpense : consumedLiters2 * price;
      const cost2 = fuelCost2 + result.gasto_manutencao + result.gastos_extras;
      const profit2 = revenue2 - cost2;
      return {
        ...result,
        km_por_litro_aplicado: consumption,
        litros_consumidos_rodagem: consumedLiters2,
        gasto_combustivel_rodagem: fuelCost2,
        custo_total_dia: cost2,
        lucro_liquido_dia: profit2,
        custo_por_km: safeDivide(cost2, result.km_rodados),
        lucro_por_km: safeDivide(profit2, result.km_rodados),
        lucro_por_hora: safeDivide(profit2, result.horas_trabalhadas),
        margem_lucro_percentual: safeDivide(profit2 * 100, revenue2)
      };
    });
    const sum = (pick) => results.reduce((total, result) => total + pick(result), 0);
    const km = sum((result) => result.km_rodados);
    const hours = sum((result) => result.horas_trabalhadas);
    const consumedLiters = sum((result) => result.litros_consumidos_rodagem);
    const fuelCost = sum((result) => result.gasto_combustivel_rodagem);
    const maintenance = sum((result) => result.gasto_manutencao);
    const extras = sum((result) => result.gastos_extras);
    const cost = sum((result) => result.custo_total_dia);
    const profit = sum((result) => result.lucro_liquido_dia);
    const revenue = profit + cost;
    return {
      lancamentos: results,
      acumuladoDia: {
        km_rodados: km,
        horas_trabalhadas: hours,
        km_por_litro_aplicado: consumption,
        modo_calculo_km_litro: mode,
        litros_consumidos_rodagem: consumedLiters,
        gasto_combustivel_rodagem: fuelCost,
        gasto_manutencao: maintenance,
        gastos_extras: extras,
        custo_total_dia: cost,
        lucro_liquido_dia: profit,
        custo_por_km: safeDivide(cost, km),
        lucro_por_km: safeDivide(profit, km),
        lucro_por_hora: safeDivide(profit, hours),
        margem_lucro_percentual: safeDivide(profit * 100, revenue)
      },
      contextoFinal: context
    };
  }
  function calculateFinancialChain(launches, initialContext = {}) {
    return recalculateDaySummary(launches, initialContext);
  }

  // checks/lib/revenue.ts
  var roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
  function normalizeRevenueItems(items) {
    return items.map((item) => {
      const bruto = roundMoney(Math.max(0, Number(item.bruto) || 0));
      const taxa = Math.min(100, Math.max(0, Number(item.taxa) || 0));
      const taxaValor = roundMoney(bruto * (taxa / 100));
      const liquido = roundMoney(bruto - taxaValor);
      const app = item.app === "Indefinido" ? "Outro" : item.app;
      return {
        id: String(item.id),
        app,
        nomeAppPersonalizado: String(item.nomeAppPersonalizado || "").trim(),
        bruto,
        taxa,
        taxaValor,
        liquido
      };
    });
  }
  function summarizeRevenue(items) {
    const normalized = normalizeRevenueItems(items);
    const bruto = roundMoney(normalized.reduce((sum, item) => sum + item.bruto, 0));
    const taxaValor = roundMoney(normalized.reduce((sum, item) => sum + item.taxaValor, 0));
    const liquido = roundMoney(normalized.reduce((sum, item) => sum + item.liquido, 0));
    const taxaPercentual = bruto > 0 ? roundMoney(taxaValor / bruto * 100) : 0;
    return { normalized, bruto, taxaValor, liquido, taxaPercentual };
  }

  // checks/lib/day-calculation.ts
  var zeroIfInvalid = (value) => {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  };
  var divide = (numerator, denominator) => denominator > 0 ? numerator / denominator : 0;
  var normalizeMaintenance = (items = []) => items.map((item, index) => ({
    description: String(item.description || "").trim() || `Manuten\xE7\xE3o ${index + 1}`,
    value: zeroIfInvalid(item.value)
  })).filter((item) => item.value > 0);
  var normalizeExtras = (items = []) => items.map((item, index) => ({
    name: String(item.name || "").trim() || `Gasto extra ${index + 1}`,
    value: zeroIfInvalid(item.value)
  })).filter((item) => item.value > 0);
  var normalizePurchases = (items = []) => items.map((item, index) => ({
    id: String(item.id || `abastecimento-${index + 1}`),
    type: item.type === "alcohol" ? "alcohol" : "gasoline",
    amount: zeroIfInvalid(item.amount),
    pricePerLiter: zeroIfInvalid(item.pricePerLiter),
    ...item.createdAt ? { createdAt: item.createdAt } : {}
  })).filter((item) => item.amount > 0 || item.pricePerLiter > 0);
  function calculateDay(rawLaunches, initialContext = {}) {
    const launches = rawLaunches.map((launch2) => {
      const revenue = summarizeRevenue(launch2.revenueItems ?? []);
      const fuelPurchases = normalizePurchases(launch2.fuelPurchases);
      const maintenanceItems = normalizeMaintenance(launch2.maintenanceItems);
      const extraItems = normalizeExtras(launch2.extraItems);
      const kmInitial = zeroIfInvalid(launch2.kmInitial);
      const kmFinal = zeroIfInvalid(launch2.kmFinal);
      const km2 = Math.max(0, kmFinal - kmInitial);
      const fuelPurchasedAmount2 = fuelPurchases.reduce((sum2, item) => sum2 + item.amount, 0);
      const fuelPurchasedLiters2 = fuelPurchases.reduce(
        (sum2, item) => sum2 + divide(item.amount, item.pricePerLiter),
        0
      );
      const latestPurchase = [...fuelPurchases].reverse().find((item) => item.amount > 0 && item.pricePerLiter > 0);
      return {
        ...launch2,
        revenue,
        fuelPurchases,
        maintenanceItems,
        extraItems,
        kmInitial,
        kmFinal,
        km: km2,
        hours: zeroIfInvalid(launch2.hoursWorked),
        fuelPurchasedAmount: fuelPurchasedAmount2,
        fuelPurchasedLiters: fuelPurchasedLiters2,
        latestPrice: latestPurchase?.pricePerLiter ?? 0,
        maintenance: maintenanceItems.reduce((sum2, item) => sum2 + item.value, 0),
        extras: extraItems.reduce((sum2, item) => sum2 + item.value, 0)
      };
    });
    const chain = calculateFinancialChain(launches.map((launch2) => ({
      receitaLiquida: launch2.revenue.liquido,
      horasTrabalhadas: launch2.hours,
      kmInicial: launch2.kmInitial,
      kmFinal: launch2.kmFinal,
      valorAbastecido: launch2.fuelPurchasedAmount,
      precoPorLitro: launch2.latestPrice,
      manutencao: launch2.maintenance,
      gastosExtras: launch2.extras,
      tanqueCheio: Boolean(launch2.fullTank),
      consumoPerfilKmL: zeroIfInvalid(launch2.consumptionKmL),
      tipoCombustivel: launch2.fuelType ?? "gasoline"
    })), initialContext);
    const lastCalculation = chain.lancamentos.at(-1);
    const latestPrice = [...launches].reverse().find((launch2) => launch2.latestPrice > 0)?.latestPrice ?? zeroIfInvalid(initialContext.ultimoPrecoPorLitro);
    let remainingLiters = zeroIfInvalid(initialContext.fuelRemainingLiters);
    const calculatedLaunches = launches.map((launch2, index) => {
      const launchCalculation = chain.lancamentos[index];
      const launchConsumptionKmL = zeroIfInvalid(launchCalculation?.km_por_litro_aplicado);
      const launchConsumptionMode = launchCalculation?.modo_calculo_km_litro ?? "estimativa_inicial";
      const fuelConsumedLiters2 = divide(launch2.km, launchConsumptionKmL);
      const fuelConsumedCost2 = fuelConsumedLiters2 * latestPrice;
      const directFuelExpense = launch2.isolatedFuelExpenseOverride === void 0 ? launch2.km <= 0 ? launch2.fuelPurchasedAmount : 0 : zeroIfInvalid(launch2.isolatedFuelExpenseOverride);
      const fuelCostForProfit2 = fuelConsumedCost2 + directFuelExpense;
      remainingLiters = Math.max(0, remainingLiters + launch2.fuelPurchasedLiters - fuelConsumedLiters2);
      const fuelRemainingValue = remainingLiters * latestPrice;
      const operatingCosts2 = fuelCostForProfit2 + launch2.maintenance + launch2.extras;
      const totalOutflows2 = launch2.revenue.taxaValor + operatingCosts2;
      const profit2 = launch2.revenue.liquido - operatingCosts2;
      return {
        id: launch2.id,
        number: launch2.number,
        date: launch2.date,
        createdAt: launch2.createdAt,
        revenueItems: launch2.revenue.normalized,
        revenueGross: launch2.revenue.bruto,
        fees: launch2.revenue.taxaValor,
        revenueNet: launch2.revenue.liquido,
        hours: launch2.hours,
        km: launch2.km,
        kmInitial: launch2.kmInitial,
        kmFinal: launch2.kmFinal,
        fuelPurchases: launch2.fuelPurchases,
        fuelPurchasedLiters: launch2.fuelPurchasedLiters,
        fuelPurchasedAmount: launch2.fuelPurchasedAmount,
        fuelPriceApplied: latestPrice,
        consumptionKmL: launchConsumptionKmL,
        consumptionMode: launchConsumptionMode,
        fuelConsumedLiters: fuelConsumedLiters2,
        fuelConsumedCost: fuelConsumedCost2,
        isolatedFuelExpense: directFuelExpense,
        fuelCostForProfit: fuelCostForProfit2,
        fuelRemainingLiters: remainingLiters,
        fuelRemainingValue,
        maintenanceItems: launch2.maintenanceItems,
        maintenance: launch2.maintenance,
        extraItems: launch2.extraItems,
        extras: launch2.extras,
        operatingCosts: operatingCosts2,
        totalOutflows: totalOutflows2,
        profit: profit2,
        costPerKm: divide(totalOutflows2, launch2.km),
        gainPerKm: divide(launch2.revenue.bruto, launch2.km),
        profitPerKm: divide(profit2, launch2.km),
        profitPerHour: divide(profit2, launch2.hours),
        marginPercent: divide(profit2 * 100, launch2.revenue.bruto)
      };
    });
    const sum = (pick) => calculatedLaunches.reduce((total, launch2) => total + pick(launch2), 0);
    const revenueGross = sum((launch2) => launch2.revenueGross);
    const fees = sum((launch2) => launch2.fees);
    const revenueNet = sum((launch2) => launch2.revenueNet);
    const hours = sum((launch2) => launch2.hours);
    const km = sum((launch2) => launch2.km);
    const fuelPurchasedLiters = sum((launch2) => launch2.fuelPurchasedLiters);
    const fuelPurchasedAmount = sum((launch2) => launch2.fuelPurchasedAmount);
    const fuelConsumedLiters = sum((launch2) => launch2.fuelConsumedLiters);
    const fuelConsumedCost = sum((launch2) => launch2.fuelConsumedCost);
    const isolatedFuelExpense = sum((launch2) => launch2.isolatedFuelExpense);
    const fuelCostForProfit = sum((launch2) => launch2.fuelCostForProfit);
    const maintenance = sum((launch2) => launch2.maintenance);
    const extras = sum((launch2) => launch2.extras);
    const operatingCosts = sum((launch2) => launch2.operatingCosts);
    const totalOutflows = sum((launch2) => launch2.totalOutflows);
    const profit = sum((launch2) => launch2.profit);
    const consumptionKmL = divide(km, fuelConsumedLiters) || zeroIfInvalid(lastCalculation?.km_por_litro_aplicado);
    const consumptionMode = lastCalculation?.modo_calculo_km_litro ?? "estimativa_inicial";
    const date = launches[0]?.date ?? "";
    const context = {
      ...chain.contextoFinal,
      fuelRemainingLiters: remainingLiters,
      fuelRemainingValue: remainingLiters * latestPrice
    };
    return {
      date,
      launchCount: calculatedLaunches.length,
      launches: calculatedLaunches,
      revenueItems: calculatedLaunches.flatMap((launch2) => launch2.revenueItems),
      revenueGross,
      fees,
      revenueNet,
      hours,
      km,
      fuelPurchases: calculatedLaunches.flatMap((launch2) => launch2.fuelPurchases),
      fuelPurchasedLiters,
      fuelPurchasedAmount,
      fuelConsumedLiters,
      fuelConsumedCost,
      isolatedFuelExpense,
      fuelCostForProfit,
      fuelPriceApplied: latestPrice,
      consumptionKmL,
      consumptionMode,
      fuelRemainingLiters: remainingLiters,
      fuelRemainingValue: remainingLiters * latestPrice,
      maintenanceItems: calculatedLaunches.flatMap((launch2) => launch2.maintenanceItems),
      maintenance,
      extraItems: calculatedLaunches.flatMap((launch2) => launch2.extraItems),
      extras,
      operatingCosts,
      totalOutflows,
      profit,
      costPerKm: divide(totalOutflows, km),
      gainPerKm: divide(revenueGross, km),
      profitPerKm: divide(profit, km),
      profitPerHour: divide(profit, hours),
      marginPercent: divide(profit * 100, revenueGross),
      context
    };
  }

  // painel.js
  var $ = (q) => document.querySelector(q);
  var view = $("main");
  var key = "fatur.lab.v1.";
  var apps = ["Uber", "99", "inDrive", "iFood", "Outro"];
  var money = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  var pad = (v) => String(v).padStart(2, "0");
  var today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(/* @__PURE__ */ new Date());
  var shift = (date, n) => new Date(Date.parse(date + "T12:00Z") + n * 864e5).toISOString().slice(0, 10);
  var short = (d) => d.slice(8) + "/" + d.slice(5, 7);
  var tone = (p) => p < 0 ? "bad" : "good";
  var read = (k, f) => {
    try {
      return JSON.parse(localStorage.getItem(key + k)) ?? f;
    } catch {
      return f;
    }
  };
  var timer;
  function notify(msg) {
    $("#toast").textContent = msg;
    clearTimeout(timer);
    timer = setTimeout(() => $("#toast").textContent = "", 3e3);
  }
  function store(k, v) {
    try {
      localStorage.setItem(key + k, JSON.stringify(v));
      return true;
    } catch {
      notify("Armazenamento indispon\xEDvel. Nada foi salvo.");
      return false;
    }
  }
  var paths = ["M3 10 12 3l9 7v11h-6v-7H9v7H3Z", "M3 20h18M5 16v-5m7 5V4m7 12V8", "M12 3v18M3 12h18", "M5 3h14v18H5ZM8 7h8M9 12h.1m6 0h.1M9 16h.1m6 0h.1", "M3 17v-6l3-6h12l3 6v6ZM3 11h18M6 17v3m12-3v3M7 14h1m8 0h1", "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z", "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0"];
  var icon = (i) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9"><path d="' + paths[i] + '"/></svg>';
  var system = matchMedia("(prefers-color-scheme:dark)");
  function theme() {
    const dark = read("dark", system.matches);
    document.documentElement.classList.toggle("dark", dark);
    $("#theme").innerHTML = icon(dark ? 6 : 5);
  }
  theme();
  system.onchange = theme;
  $("#theme").onclick = () => {
    store("dark", !document.documentElement.classList.contains("dark"));
    theme();
  };
  var install;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    install = e;
  });
  $("#install").onclick = () => {
    if (install) {
      install.prompt();
      install = null;
    } else $("dialog").showModal();
  };
  var labels = ["In\xEDcio", "An\xE1lise", "Lan\xE7ar", "Corrida", "Ve\xEDculo"];
  var page = 0;
  var period = 7;
  var selected = today();
  var month = today().slice(0, 7);
  var step = 0;
  var btn = (label, action, cls = "") => '<button type="button" class="' + cls + '" data-a="' + action + '">' + label + "</button>";
  var pair = (label, value) => '<div class="row line"><p>' + label + "</p><b>" + value + "</b></div>";
  var field = (label, k, v, min = 0, max = 999999, increment = "0.01") => "<label>" + label + '<input name="' + k + '" type="number" inputmode="decimal" required min="' + min + '" max="' + max + '" step="' + increment + '" value="' + (Number.isFinite(v) ? v : "") + '"></label>';
  var inc = (rows, k) => rows.reduce((v, r) => v + r[k], 0);
  var ratio = (n, d) => d ? money(n / d) : "\u2014";
  function launch(r) {
    return { date: r.date, kmInitial: r.start, kmFinal: r.end, hoursWorked: r.hours, isolatedFuelExpenseOverride: r.fuel, maintenanceItems: [{ description: "Servi\xE7o", value: r.service }], extraItems: [{ name: "Outros", value: r.extra }], revenueItems: [{ id: r.id, app: r.app === 3 || r.app === 4 ? "Outro" : apps[r.app], nomeAppPersonalizado: apps[r.app], bruto: r.gross, taxa: r.fee }] };
  }
  function sample() {
    return Array.from({ length: 42 }, (_, i) => ({ id: "s" + i, date: shift(today(), -i), app: i % 4, gross: i ? 150 + i * 79 % 180 : 280, fee: 15, hours: i ? 8 + i % 3 : 10, start: 45e3 - i * 120, end: 45100 - i * 120, fuel: i ? 56 + i % 7 : 95, service: i === 4 ? 240 : 0, extra: 8 }));
  }
  function records() {
    let rows = read("sample", true) ? sample() : [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(key + "row.")) {
        const r = read(k.slice(key.length), null);
        if (r) rows.push(r);
      }
    }
    return rows;
  }
  function data(rows) {
    const groups = /* @__PURE__ */ new Map();
    for (const r of rows) {
      if (!groups.has(r.date)) groups.set(r.date, []);
      groups.get(r.date).push(launch(r));
    }
    return [...groups.values()].map((group) => calculateDay(group)).sort((a, b) => a.date.localeCompare(b.date));
  }
  function totals(days) {
    const profit = inc(days, "profit"), gross = inc(days, "revenueGross"), km = inc(days, "km"), hours = inc(days, "hours");
    return { profit, gross, km, hours, cost: gross - profit, fuel: inc(days, "fuelCostForProfit") };
  }
  function hero(t, title) {
    return '<section class="card hero"><p>' + title + '</p><strong class="big ' + tone(t.profit) + '">' + money(t.profit) + '</strong><div class="cols">' + [["Faturamento", money(t.gross)], ["Taxas e gastos", money(t.cost)], ["Lucro por hora", ratio(t.profit, t.hours)], ["Lucro por km", ratio(t.profit, t.km)]].map(([l, v]) => "<div><small>" + l + "</small><strong>" + v + "</strong></div>").join("") + "</div></section>";
  }
  function goals(day, m) {
    const g = read("goals", { daily: 220, monthly: 4500 });
    return '<section class="card stack"><div class="row"><h2>Minhas metas</h2>' + btn("Ajustar", "goals") + "</div>" + [[day, g.daily, "Hoje"], [m, g.monthly, "M\xEAs"]].map(([n, d, l]) => '<div><div class="row"><b>' + l + "</b><small>" + money(n) + " de " + money(d) + '</small></div><progress aria-label="Meta ' + l + '" max="' + d + '" value="' + Math.max(0, n) + '"></progress><p>' + (n >= d ? "Meta atingida!" : "Faltam " + money(d - n)) + "</p></div>").join("") + "</section>";
  }
  function graph(days) {
    const week = Array.from({ length: 7 }, (_, i) => shift(today(), i - 6)).map((date) => days.find((d) => d.date === date) || { date, profit: 0 });
    const max = Math.max(1, ...week.map((d) => Math.abs(d.profit)));
    return '<section class="card stack"><div class="row"><h2>Lucro em 7 dias</h2>' + btn("Ver an\xE1lise", "p1") + '</div><div class="bars">' + week.map((d) => btn('<i class="' + (d.profit < 0 ? "loss" : "") + '" style="height:' + Math.max(3, Math.abs(d.profit) / max * 90) + 'px"></i>' + short(d.date), "day" + d.date, d.date === selected ? "on" : "")).join("") + "</div>" + details(days) + "</section>";
  }
  function details(days) {
    const d = days.find((d2) => d2.date === selected);
    return '<div class="note">' + short(selected) + " \xB7 " + (d ? "Lucro de <b>" + money(d.profit) + "</b> em " + Math.round(d.km * 10) / 10 + " km \xB7 " + d.hours.toFixed(1).replace(".", ",") + " h" : "Sem lan\xE7amentos") + "</div>";
  }
  function insights(days, n) {
    const t = today(), now = days.filter((d) => d.date > shift(t, -n) && d.date <= t), past = days.filter((d) => d.date > shift(t, -2 * n) && d.date <= shift(t, -n));
    if (!now.length) return "<p>Registre uma jornada para receber sua an\xE1lise.</p>";
    const best = now.reduce((a2, b2) => a2.profit > b2.profit ? a2 : b2), a = totals(now), b = totals(past);
    return '<div class="stack"><h2>Resumo de ' + n + ' dias</h2><div class="note">Melhor resultado em ' + short(best.date) + " \xB7 <b>" + money(best.profit) + "</b></div>" + (past.length ? "<p>Varia\xE7\xE3o em rela\xE7\xE3o aos " + n + " dias anteriores</p><div>" + [["Receita", "gross"], ["Combust\xEDvel", "fuel"], ["Lucro", "profit"]].map(([l, k]) => pair(l, (a[k] > b[k] ? "+" : "") + money(a[k] - b[k]))).join("") + "</div>" : "<p>Sem dados para comparar com o per\xEDodo anterior.</p>") + "</div>";
  }
  function calendar(days) {
    const first = month + "-01", count = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
    let cells = "DSTQQSS".split("").map((c) => "<small>" + c + "</small>").join("") + "<i></i>".repeat((/* @__PURE__ */ new Date(first + "T12:00Z")).getUTCDay());
    for (let i = 1; i <= count; i++) {
      const date = month + "-" + pad(i), d = days.find((x) => x.date === date);
      cells += btn(i, "day" + date, (d ? d.profit < 0 ? "loss" : "win" : "") + (selected === date ? " on" : ""));
    }
    return '<section class="card stack"><div class="row">' + btn("\u2190", "prev") + "<b>" + month.split("-").reverse().join("/") + "</b>" + btn("\u2192", "next") + '</div><div class="cal">' + cells + "</div><small>Verde \xB7 saldo positivo ou zero &nbsp; Vermelho \xB7 preju\xEDzo</small>" + details(days) + "</section>";
  }
  function report(rows, days) {
    const recent = (r) => r.date > shift(today(), -period) && r.date <= today(), subset = days.filter(recent), t = totals(subset);
    let ranking = apps.map((name, i) => ({ name, ...totals(data(rows.filter((r) => recent(r) && r.app === i))) })).filter((x) => x.hours || x.gross).sort((a, b) => b.profit - a.profit);
    const msg = "FaturApp \u2022 Demonstra\xE7\xE3o de " + period + " dias\nReceita " + money(t.gross) + "\nDespesas " + money(t.cost) + "\nLucro " + money(t.profit) + "\nPor hora " + ratio(t.profit, t.hours);
    return '<div class="row"><h1>Minha an\xE1lise</h1><div class="tabs">' + [1, 7, 30].map((n) => btn(n === 1 ? "Hoje" : n + " dias", "period" + n, n === period ? "on" : "")).join("") + '</div></div><div class="grid"><div class="stack">' + hero(t, "Lucro l\xEDquido \xB7 " + short(shift(today(), 1 - period)) + " a " + short(today())) + '<section class="card"><h2>Lucro por aplicativo</h2>' + ranking.map((r) => pair(r.name, money(r.profit) + " \xB7 " + ratio(r.profit, r.hours) + "/h")).join("") + '<p class="spaced">Cada viagem ou turno leva os gastos atribu\xEDdos ao aplicativo no lan\xE7amento.</p></section><section class="card"><h2>Extrato di\xE1rio</h2>' + subset.slice().reverse().map((d) => pair(short(d.date), money(d.profit))).join("") + '</section></div><div class="stack">' + calendar(days) + '<section class="card">' + insights(days, period) + '</section><div class="row">' + btn("Imprimir / PDF", "pdf") + '<a class="btn primary" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' + encodeURIComponent(msg) + '">WhatsApp \u2197</a></div><small>O WhatsApp abre com o resumo preenchido. Voc\xEA escolhe se quer enviar.</small></div></div>';
  }
  var fresh = () => ({ date: today(), app: 0, gross: null, fee: 0, start: read("last", 0), end: null, hours: null, fuel: 0, service: 0, extra: 0 });
  var draft = read("draft", null) || fresh();
  if (typeof draft.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) draft.date = today();
  function wizard() {
    const labels2 = ["Receita", "Jornada", "Despesas", "Revis\xE3o"], r = draft;
    const sections = [
      '<label>Data<input type="date" name="date" required max="' + today() + '" value="' + r.date + '"></label><label>Aplicativo<select name="app">' + apps.map((a, i) => '<option value="' + i + '" ' + (i === r.app ? "selected" : "") + ">" + a + "</option>").join("") + "</select></label>" + field("Receita (R$)", "gross", r.gross) + field("Taxa do aplicativo (%)", "fee", r.fee, 0, 100) + "<p>Se j\xE1 recebeu o valor l\xEDquido, use taxa zero.</p>",
      field("Horas trabalhadas (1,5 = 1h30)", "hours", r.hours, 0.01, 24) + '<div class="cols">' + field("Km inicial", "start", r.start, 0, 9999999) + field("Km final", "end", r.end, 0, 9999999) + "</div><p>O \xFAltimo km final salvo aparece como sugest\xE3o.</p>",
      field("Combust\xEDvel consumido (R$)", "fuel", r.fuel) + field("Manuten\xE7\xE3o (R$)", "service", r.service) + field("Outros gastos (R$)", "extra", r.extra) + "<p>Considere apenas os gastos deste turno. Evite contar o mesmo custo em dois aplicativos.</p>",
      "<div>" + pair("Data", short(r.date)) + pair("Aplicativo", apps[r.app]) + pair("Jornada", r.hours + " h \xB7 " + (r.end - r.start) + " km") + pair("Taxa", r.fee + "%") + pair("Combust\xEDvel", money(r.fuel || 0)) + pair("Manuten\xE7\xE3o", money(r.service || 0)) + pair("Outros gastos", money(r.extra || 0)) + "</div>"
    ];
    return '<h1>Novo turno</h1><div class="grid"><form id="entry" class="card stack"><small>ETAPA ' + (step + 1) + ' DE 4</small><progress max="4" value="' + (step + 1) + '"></progress><h2>' + labels2[step] + "</h2>" + sections[step] + '<div class="row">' + (step ? btn("Voltar", "back") : "") + '<button class="primary">' + (step === 3 ? "Salvar turno" : "Continuar") + '</button></div></form><div class="stack"><div id="summary"></div><p>Rascunho salvo neste navegador. Use dados fict\xEDcios.</p></div></div>';
  }
  function summary() {
    $("#summary").innerHTML = hero(totals([calculateDay([launch(draft)])]), "Lucro estimado deste turno");
  }
  function ride() {
    return '<h1>Vale a corrida?</h1><div class="grid"><form id="ride" class="card stack">' + field("Valor l\xEDquido oferecido (R$)", "value", 25, 0) + '<div class="cols">' + field("Km at\xE9 buscar", "pickup", 2) + field("Km da corrida", "distance", 10, 0.01) + "</div>" + field("Tempo total em minutos", "minutes", 30, 1, 1440, 1) + field("Custo por km (R$)", "cost", 0.72) + field("Meta l\xEDquida por hora (R$)", "target", 25, 0.01) + '</form><section id="answer"></section></div>';
  }
  function estimate() {
    const f = $("#ride"), v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, Number(x)]));
    if (!f.checkValidity()) {
      $("#answer").innerHTML = "<p>Confira os valores.</p>";
      return;
    }
    const km = v.pickup + v.distance, profit = v.value - km * v.cost, hours = v.minutes / 60;
    $("#answer").innerHTML = hero({ profit, gross: v.value, cost: km * v.cost, hours, km }, profit >= v.target * hours ? "Atinge sua meta por hora" : "Abaixo da sua meta") + '<div class="note spaced">Oferta l\xEDquida m\xEDnima para a meta <b>' + money(Math.ceil((km * v.cost + v.target * hours) * 100 - 1e-7) / 100) + "</b></div>";
  }
  function vehicle(rows) {
    const v = read("car", { odo: read("last", 45100), oil: 5e4, tires: 55e3 }), g = read("goals", { daily: 220, monthly: 4500 });
    const due = (l, n) => pair(l, n > v.odo ? "Em " + (n - v.odo).toFixed(1) + " km" : n === v.odo ? "Hoje" : "Revis\xE3o atrasada");
    return '<h1>Ve\xEDculo e metas</h1><div class="grid"><form id="vehicle" class="card stack"><h2>Manuten\xE7\xE3o</h2>' + field("Hod\xF4metro atual (km)", "odo", v.odo, 0, 9999999) + field("Pr\xF3xima troca de \xF3leo (km)", "oil", v.oil, 0, 9999999) + field("Pr\xF3xima revis\xE3o de pneus (km)", "tires", v.tires, 0, 9999999) + '<button class="primary">Salvar manuten\xE7\xE3o</button><div>' + due("\xD3leo", v.oil) + due("Pneus", v.tires) + pair("Gasto no m\xEAs", money(inc(rows.filter((r) => r.date.startsWith(today().slice(0, 7))), "service"))) + '</div></form><div class="stack"><form id="goals" class="card stack"><h2>Metas de lucro</h2>' + field("Por dia (R$)", "daily", g.daily, 0.01) + field("Por m\xEAs (R$)", "monthly", g.monthly, 0.01) + '<button class="primary">Salvar metas</button></form><section class="card stack"><h2>Dados de demonstra\xE7\xE3o</h2><p>Os exemplos s\xE3o fict\xEDcios. Seus turnos de teste permanecem no navegador.</p>' + btn(read("sample", true) ? "Ocultar exemplos" : "Mostrar exemplos", "sample") + "</section></div></div>";
  }
  function render() {
    const rows = records(), days = data(rows), day = totals(days.filter((d) => d.date === today())), m = totals(days.filter((d) => d.date.startsWith(today().slice(0, 7))));
    $("nav").innerHTML = labels.map((l, i) => btn(icon(i) + l, "p" + i, i === 2 ? "add" : "")).join("");
    $("nav").children[page].setAttribute("aria-current", "page");
    view.innerHTML = [() => '<div class="row"><h1>Seu dia na pista</h1><p>' + short(today()) + ' \xB7 Bras\xEDlia</p></div><div class="grid">' + hero(day, "Lucro l\xEDquido de hoje") + goals(day.profit, m.profit) + graph(days) + '<section class="card">' + insights(days, 7) + '</section></div><div class="row card"><div><p>Lucro do m\xEAs</p><h2>' + money(m.profit) + "</h2></div>" + btn("Novo turno +", "p2", "primary") + "</div>", () => report(rows, days), wizard, ride, () => vehicle(rows)][page]() + '<p class="foot" id="connection"></p>';
    if (page === 2) summary();
    if (page === 0 && read("sample", true)) {
      const info = document.createElement("div");
      info.className = "row note";
      info.innerHTML = "Exemplos fict\xEDcios ativos" + btn("Ocultar exemplos", "sample");
      view.insertBefore(info, $("#connection"));
    }
    if (page === 3) estimate();
    statusLine();
  }
  function statusLine() {
    $("#connection").textContent = (navigator.onLine ? "" : "Sem internet \xB7 ") + "Ambiente de teste \xB7 Apenas neste navegador \xB7 " + (read("sample", true) ? "Exemplos ativos" : "Exemplos ocultos");
  }
  view.oninput = (e) => {
    if (page === 3) estimate();
    if (page !== 2) return;
    const el = e.target;
    if (el.name === "date" && !el.value) {
      draft.date = "";
      return;
    }
    draft[el.name] = el.name === "date" ? el.value : el.value === "" ? null : Number(el.value);
    store("draft", draft);
    summary();
  };
  view.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === "ride") return;
    if (form.id === "entry") {
      if (step === 1 && draft.end < draft.start) {
        notify("Km final menor que o inicial.");
        return;
      }
      if (step < 3) step++;
      else {
        const id = crypto.randomUUID?.() || Date.now() + "-" + Math.random();
        if (!store("row." + id, { ...draft, id })) return;
        store("last", draft.end);
        const car = read("car", null);
        if (car && draft.end > car.odo) store("car", { ...car, odo: draft.end });
        draft = fresh();
        store("draft", draft);
        page = step = 0;
        notify("Turno salvo no dispositivo");
      }
    } else {
      const data2 = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, Number(v)]));
      if (!store(form.id === "vehicle" ? "car" : "goals", data2)) return;
      notify("Altera\xE7\xF5es salvas");
    }
    render();
    scrollTo(0, 0);
  };
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (!a) return;
    let top = false;
    if (/^p[0-4]$/.test(a)) {
      page = +a[1];
      top = true;
    }
    if (a === "goals") {
      page = 4;
      top = true;
    }
    if (a === "sample") {
      store("sample", !read("sample", true));
      top = true;
    }
    if (a === "back") step = Math.max(0, step - 1);
    if (a.startsWith("period")) period = +a.slice(6);
    if (a.startsWith("day")) selected = a.slice(3);
    if (a === "prev" || a === "next") {
      let d = /* @__PURE__ */ new Date(month + "-01T12:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + (a === "prev" ? -1 : 1));
      month = d.toISOString().slice(0, 7);
      selected = month + "-01";
    }
    if (a === "pdf") {
      window.print();
      return;
    }
    render();
    if (top) scrollTo(0, 0);
    if (a === "goals") $("#goals").scrollIntoView();
  });
  window.addEventListener("storage", (e) => {
    if (e.key?.startsWith(key)) {
      theme();
      if (page < 2) render();
    }
  });
  window.addEventListener("offline", statusLine);
  window.addEventListener("online", () => {
    if (page < 2) render();
    else statusLine();
  });
  render();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("./sw.js").catch(() => notify("N\xE3o foi poss\xEDvel ativar o modo offline."));
})();
