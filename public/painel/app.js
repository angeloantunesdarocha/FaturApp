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
    for (const launch of launches) {
      const calculated = calculateLaunch(launch, context);
      calculatedLaunches.push(calculated.result);
      context = calculated.context;
    }
    const latestCalculation = calculatedLaunches.at(-1);
    const consumption = latestCalculation?.km_por_litro_aplicado ?? 0;
    const mode = latestCalculation?.modo_calculo_km_litro ?? "estimativa_inicial";
    const latestPrice = [...launches].reverse().find(
      (launch) => finiteNonNegative(launch.valorAbastecido) > 0 && finiteNonNegative(launch.precoPorLitro) > 0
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
    const launches = rawLaunches.map((launch) => {
      const revenue = summarizeRevenue(launch.revenueItems ?? []);
      const fuelPurchases = normalizePurchases(launch.fuelPurchases);
      const maintenanceItems = normalizeMaintenance(launch.maintenanceItems);
      const extraItems = normalizeExtras(launch.extraItems);
      const kmInitial = zeroIfInvalid(launch.kmInitial);
      const kmFinal = zeroIfInvalid(launch.kmFinal);
      const km2 = Math.max(0, kmFinal - kmInitial);
      const fuelPurchasedAmount2 = fuelPurchases.reduce((sum2, item) => sum2 + item.amount, 0);
      const fuelPurchasedLiters2 = fuelPurchases.reduce(
        (sum2, item) => sum2 + divide(item.amount, item.pricePerLiter),
        0
      );
      const latestPurchase = [...fuelPurchases].reverse().find((item) => item.amount > 0 && item.pricePerLiter > 0);
      return {
        ...launch,
        revenue,
        fuelPurchases,
        maintenanceItems,
        extraItems,
        kmInitial,
        kmFinal,
        km: km2,
        hours: zeroIfInvalid(launch.hoursWorked),
        fuelPurchasedAmount: fuelPurchasedAmount2,
        fuelPurchasedLiters: fuelPurchasedLiters2,
        latestPrice: latestPurchase?.pricePerLiter ?? 0,
        maintenance: maintenanceItems.reduce((sum2, item) => sum2 + item.value, 0),
        extras: extraItems.reduce((sum2, item) => sum2 + item.value, 0)
      };
    });
    const chain = calculateFinancialChain(launches.map((launch) => ({
      receitaLiquida: launch.revenue.liquido,
      horasTrabalhadas: launch.hours,
      kmInicial: launch.kmInitial,
      kmFinal: launch.kmFinal,
      valorAbastecido: launch.fuelPurchasedAmount,
      precoPorLitro: launch.latestPrice,
      manutencao: launch.maintenance,
      gastosExtras: launch.extras,
      tanqueCheio: Boolean(launch.fullTank),
      consumoPerfilKmL: zeroIfInvalid(launch.consumptionKmL),
      tipoCombustivel: launch.fuelType ?? "gasoline"
    })), initialContext);
    const lastCalculation = chain.lancamentos.at(-1);
    const latestPrice = [...launches].reverse().find((launch) => launch.latestPrice > 0)?.latestPrice ?? zeroIfInvalid(initialContext.ultimoPrecoPorLitro);
    let remainingLiters = zeroIfInvalid(initialContext.fuelRemainingLiters);
    const calculatedLaunches = launches.map((launch, index) => {
      const launchCalculation = chain.lancamentos[index];
      const launchConsumptionKmL = zeroIfInvalid(launchCalculation?.km_por_litro_aplicado);
      const launchConsumptionMode = launchCalculation?.modo_calculo_km_litro ?? "estimativa_inicial";
      const fuelConsumedLiters2 = divide(launch.km, launchConsumptionKmL);
      const fuelConsumedCost2 = fuelConsumedLiters2 * latestPrice;
      const directFuelExpense = launch.isolatedFuelExpenseOverride === void 0 ? launch.km <= 0 ? launch.fuelPurchasedAmount : 0 : zeroIfInvalid(launch.isolatedFuelExpenseOverride);
      const fuelCostForProfit2 = fuelConsumedCost2 + directFuelExpense;
      remainingLiters = Math.max(0, remainingLiters + launch.fuelPurchasedLiters - fuelConsumedLiters2);
      const fuelRemainingValue = remainingLiters * latestPrice;
      const operatingCosts2 = fuelCostForProfit2 + launch.maintenance + launch.extras;
      const totalOutflows2 = launch.revenue.taxaValor + operatingCosts2;
      const profit2 = launch.revenue.liquido - operatingCosts2;
      return {
        id: launch.id,
        number: launch.number,
        date: launch.date,
        createdAt: launch.createdAt,
        revenueItems: launch.revenue.normalized,
        revenueGross: launch.revenue.bruto,
        fees: launch.revenue.taxaValor,
        revenueNet: launch.revenue.liquido,
        hours: launch.hours,
        km: launch.km,
        kmInitial: launch.kmInitial,
        kmFinal: launch.kmFinal,
        fuelPurchases: launch.fuelPurchases,
        fuelPurchasedLiters: launch.fuelPurchasedLiters,
        fuelPurchasedAmount: launch.fuelPurchasedAmount,
        fuelPriceApplied: latestPrice,
        consumptionKmL: launchConsumptionKmL,
        consumptionMode: launchConsumptionMode,
        fuelConsumedLiters: fuelConsumedLiters2,
        fuelConsumedCost: fuelConsumedCost2,
        isolatedFuelExpense: directFuelExpense,
        fuelCostForProfit: fuelCostForProfit2,
        fuelRemainingLiters: remainingLiters,
        fuelRemainingValue,
        maintenanceItems: launch.maintenanceItems,
        maintenance: launch.maintenance,
        extraItems: launch.extraItems,
        extras: launch.extras,
        operatingCosts: operatingCosts2,
        totalOutflows: totalOutflows2,
        profit: profit2,
        costPerKm: divide(totalOutflows2, launch.km),
        gainPerKm: divide(launch.revenue.bruto, launch.km),
        profitPerKm: divide(profit2, launch.km),
        profitPerHour: divide(profit2, launch.hours),
        marginPercent: divide(profit2 * 100, launch.revenue.bruto)
      };
    });
    const sum = (pick) => calculatedLaunches.reduce((total, launch) => total + pick(launch), 0);
    const revenueGross = sum((launch) => launch.revenueGross);
    const fees = sum((launch) => launch.fees);
    const revenueNet = sum((launch) => launch.revenueNet);
    const hours = sum((launch) => launch.hours);
    const km = sum((launch) => launch.km);
    const fuelPurchasedLiters = sum((launch) => launch.fuelPurchasedLiters);
    const fuelPurchasedAmount = sum((launch) => launch.fuelPurchasedAmount);
    const fuelConsumedLiters = sum((launch) => launch.fuelConsumedLiters);
    const fuelConsumedCost = sum((launch) => launch.fuelConsumedCost);
    const isolatedFuelExpense = sum((launch) => launch.isolatedFuelExpense);
    const fuelCostForProfit = sum((launch) => launch.fuelCostForProfit);
    const maintenance = sum((launch) => launch.maintenance);
    const extras = sum((launch) => launch.extras);
    const operatingCosts = sum((launch) => launch.operatingCosts);
    const totalOutflows = sum((launch) => launch.totalOutflows);
    const profit = sum((launch) => launch.profit);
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
      revenueItems: calculatedLaunches.flatMap((launch) => launch.revenueItems),
      revenueGross,
      fees,
      revenueNet,
      hours,
      km,
      fuelPurchases: calculatedLaunches.flatMap((launch) => launch.fuelPurchases),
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
      maintenanceItems: calculatedLaunches.flatMap((launch) => launch.maintenanceItems),
      maintenance,
      extraItems: calculatedLaunches.flatMap((launch) => launch.extraItems),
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

  // painel-edit.js
  var currentDevice = () => document.cookie.split("; ").find((x) => x.startsWith("fatur_device="))?.slice(13);
  async function request(input) {
    const res = await fetch("/api/painel", { method: "POST", headers: { "Content-Type": "application/json", "X-FaturApp": "painel" }, body: JSON.stringify(input), cache: "no-store", signal: AbortSignal.timeout(15e3) });
    if (res.status === 401 || res.status === 409) {
      document.body.textContent = "Entre novamente para continuar.";
      location.replace("/login");
      throw Error("session");
    }
    if (!res.ok) throw Error("network");
    return res.json();
  }
  async function boot() {
    let initial;
    try {
      initial = await request({});
    } catch (e) {
      if (e.message === "session") return;
    }
    const owner = initial?.owner || currentDevice();
    if (!owner || !/^[a-f0-9-]{36}$/i.test(owner)) {
      document.querySelector("main").innerHTML = '<p>Conecte-se \xE0 internet para abrir a conta.</p><a href="/painel/index.html">Tentar novamente</a>';
      return;
    }
    start(owner, initial);
  }
  function start(owner, initial) {
    let syncing = false, pendingSync = false, state = "Salvo neste dispositivo";
    const queueable = (k) => /^(car|goals|(row|closed)\.[a-zA-Z0-9-]{1,64})$/.test(k);
    const valid = (k, x) => {
      if (!queueable(k) || !x || typeof x !== "object" || Array.isArray(x)) return false;
      if (k === "car") return ["oil", "tires", "odo"].every((f) => Number.isFinite(x[f]));
      if (k === "goals") return ["daily", "monthly"].every((f) => Number.isFinite(x[f]) && x[f] > 0);
      if (k.startsWith("closed.")) return x.hours === null || Number.isFinite(x.hours);
      return x.v === 2 && k === "row." + x.id && /^[a-zA-Z0-9-]{1,64}$/.test(x.batch) && typeof x.date === "string" && /^\d{4}-\d\d-\d\d$/.test(x.date) && Number.isInteger(x.app) && x.app >= 0 && x.app < 10 && Number.isFinite(x.gross) && ["fee", "hours", "start", "end", "fuel", "service", "extra", "at"].every((f) => x[f] == null || Number.isFinite(x[f]));
    };
    function apply(snapshot, sent = {}) {
      if (snapshot.owner !== owner) throw Error("session");
      for (const [k, v] of Object.entries(snapshot.items)) {
        if (!valid(k, v)) continue;
        const marker = key + "out." + k, queued = localStorage.getItem(marker);
        if (queued && queued !== JSON.stringify(sent[k])) continue;
        if (queued && sent[k]?.revision && sent[k].revision !== v.revision)
          notify("Edi\xE7\xE3o n\xE3o aplicada. O turno foi fechado ou a corrida j\xE1 foi alterada em outro dispositivo.");
        localStorage.setItem(key + k, JSON.stringify(v));
        if (queued) localStorage.removeItem(marker);
      }
      if (snapshot.history) localStorage.setItem(key + "history", JSON.stringify(snapshot.history));
    }
    function queue(k, v) {
      if (!queueable(k)) return;
      localStorage.setItem(key + "out." + k, JSON.stringify(v));
      state = "Sincroniza\xE7\xE3o pendente";
      clearTimeout(pendingSync);
      pendingSync = setTimeout(() => sync(), 240);
    }
    async function sync(history2 = false) {
      if (syncing || !navigator.onLine) return;
      if (currentDevice() !== owner) {
        state = "Sess\xE3o alterada \xB7 reabra o painel";
        statusLine();
        return;
      }
      syncing = true;
      try {
        const items = {};
        for (const full of Object.keys(localStorage).filter((k) => k.startsWith(key + "out.")).sort((a, b) => Number(a.startsWith(key + "out.closed.")) - Number(b.startsWith(key + "out.closed."))).slice(0, 80)) {
          const k = full.slice((key + "out.").length);
          items[k] = JSON.parse(localStorage.getItem(full));
        }
        const result = await request({ owner, items, history: history2 });
        apply(result, items);
        const more = Object.keys(localStorage).some((k) => k.startsWith(key + "out."));
        state = more ? "Sincroniza\xE7\xE3o pendente" : "Sincronizado";
        if (more) setTimeout(() => sync(), 400);
        if (page < 2 && !closing && !view.contains(document.activeElement) && !document.activeElement?.closest("form")) render();
      } catch {
        state = "Sem sincroniza\xE7\xE3o \xB7 tentando novamente";
      } finally {
        syncing = false;
        statusLine();
      }
    }
    const $ = (q) => document.querySelector(q), view = $("main"), key = "fatur.account." + owner + ".", apps = ["Sem aplicativo", "MobJan", "Carona38", "100% Eletric", "Coruj\xE3o", "Rota38", "Viir", "99", "iFood", "Outro", "Hist\xF3rico anterior"];
    const money = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }), pad = (v) => String(v).padStart(2, "0");
    const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(/* @__PURE__ */ new Date());
    const shift = (date, n) => new Date(Date.parse(date + "T12:00Z") + n * 864e5).toISOString().slice(0, 10);
    const short = (d) => d.slice(8) + "/" + d.slice(5, 7), tone = (p) => p < 0 ? "bad" : "good";
    const read = (k, f) => {
      try {
        return JSON.parse(localStorage.getItem(key + k)) ?? f;
      } catch {
        return f;
      }
    };
    let timer;
    function notify(msg) {
      $("#toast").textContent = msg;
      clearTimeout(timer);
      timer = setTimeout(() => $("#toast").textContent = "", 3e3);
    }
    function store(k, v) {
      try {
        localStorage.setItem(key + k, JSON.stringify(v));
        queue(k, v);
        return true;
      } catch {
        notify("Armazenamento indispon\xEDvel. Nada foi salvo.");
        return false;
      }
    }
    const paths = ["M3 10 12 3l9 7v11h-6v-7H9v7H3Z", "M3 20h18M5 16v-5m7 5V4m7 12V8", "M12 3v18M3 12h18", "M5 3h14v18H5ZM8 7h8M9 12h.1m6 0h.1M9 16h.1m6 0h.1", "M3 17v-6l3-6h12l3 6v6ZM3 11h18M6 17v3m12-3v3M7 14h1m8 0h1", "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z", "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0"];
    const icon = (i) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9"><path d="' + paths[i] + '"/></svg>';
    const system = matchMedia("(prefers-color-scheme:dark)");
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
    let install;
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
    const labels = ["In\xEDcio", "An\xE1lise", "Lan\xE7ar", "Corrida", "Ve\xEDculo"];
    const routes = ["inicio", "analise", "lancar", "corrida", "veiculo"];
    function fromHash() {
      return location.hash === "#conta" ? 4 : Math.max(0, routes.indexOf(location.hash.slice(1)));
    }
    let page = fromHash(), selected = today(), month = today().slice(0, 7), step = 0;
    const btn = (label, action, cls = "") => '<button type="button" class="' + cls + '" data-a="' + action + '">' + label + "</button>";
    const pair = (label, value) => '<div class="row line"><p>' + label + "</p><b>" + value + "</b></div>";
    const field = (label, k, v, min = 0, max = 999999, increment = "0.01") => "<label>" + label + '<input name="' + k + '" type="number" inputmode="decimal" required min="' + min + '" max="' + max + '" step="' + increment + '" value="' + (Number.isFinite(v) ? v : "") + '"></label>';
    const inc = (rows, k) => rows.reduce((v, r) => v + r[k], 0);
    const ratio = (n, d) => d ? money(n / d) : "\u2014";
    function launch(r) {
      return { date: r.date, kmInitial: r.start ?? 0, kmFinal: r.start == null || r.end == null ? r.start ?? 0 : r.end, hoursWorked: r.hours, isolatedFuelExpenseOverride: r.fuel, maintenanceItems: [{ description: "Servi\xE7o", value: r.service }], extraItems: [{ name: "Outros", value: r.extra }], revenueItems: [{ id: r.id, app: r.app === 7 ? "99" : "Outro", nomeAppPersonalizado: apps[r.app], bruto: r.gross, taxa: r.fee }] };
    }
    function records() {
      let rows = read("history", []).map((h) => ({ ...h, app: 10, id: "history-" + h.date, legacy: true, start: 0, end: h.km }));
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(key + "row.")) {
          const r = read(k.slice(key.length), null);
          if (r) rows.push(r.v === 2 ? r : { ...r, app: [9, 7, 9, 8, 9][r.app] ?? 0 });
        }
      }
      return rows;
    }
    function data(rows, aggregate = true) {
      const groups = /* @__PURE__ */ new Map();
      for (const r of rows) {
        if (!groups.has(r.date)) groups.set(r.date, []);
        groups.get(r.date).push(r);
      }
      return [...groups.values()].map((group) => {
        const current = group.filter((r) => !r.legacy);
        const day = calculateDay(current.length ? current.map(launch) : [{ date: group[0].date }]);
        for (const r of group.filter((r2) => r2.legacy)) {
          day.profit += r.profit;
          day.revenueGross += r.gross;
          day.km += r.km;
          day.fuelCostForProfit += r.fuel;
        }
        const batches = /* @__PURE__ */ new Map();
        for (const r of group) {
          const id = r.batch || r.id;
          if (!batches.has(id)) batches.set(id, []);
          batches.get(id).push(r);
        }
        day.hours = 0;
        for (const [id, rs] of batches) {
          const total = aggregate && read("closed." + id, null)?.hours;
          if (!total && rs.some((r) => !r.hours)) {
            day.hours = null;
            break;
          }
          day.hours += total || inc(rs, "hours");
        }
        if (group.some((r) => r.end == null || r.start == null)) day.km = null;
        return day;
      }).sort((a, b) => a.date.localeCompare(b.date));
    }
    function totals(days) {
      const profit = inc(days, "profit"), gross = inc(days, "revenueGross"), km = days.some((d) => d.km == null) ? 0 : inc(days, "km"), hours = days.some((d) => d.hours == null) ? 0 : inc(days, "hours");
      return { profit, gross, km, hours, cost: gross - profit, fuel: inc(days, "fuelCostForProfit") };
    }
    function hero(t, title, scope = "") {
      const rideOnly = scope === "trip", daily = scope === "day";
      const metrics = [
        ["Faturamento bruto", money(t.gross)],
        ["Taxas e gastos", money(t.cost)],
        [rideOnly ? "Equivalente por hora" : "Lucro l\xEDquido por hora", ratio(t.profit, t.hours)],
        ["Lucro por km", ratio(t.profit, t.km)]
      ];
      if (daily) metrics.push(["Tempo total", t.hours ? durationText(t.hours) : "\u2014"], ["Dist\xE2ncia total", t.km ? kmText(t.km) : "\u2014"], ["Bruto por hora", ratio(t.gross, t.hours)], ["Custo por km", ratio(t.cost, t.km)]);
      let note = "";
      if (rideOnly) note = t.hours ? money(t.profit) + " em " + durationText(t.hours) + ". O valor por hora mostra quanto renderia em 60 minutos nesse ritmo. Esta pr\xE9via considera s\xF3 a corrida atual." : "Informe a dura\xE7\xE3o para ver o equivalente por hora.";
      if (daily) note = t.hours ? "M\xE9dia por hora = lucro l\xEDquido do dia \xF7 tempo total em horas." : t.gross || t.cost ? "Para calcular a m\xE9dia por hora, informe as dura\xE7\xF5es ou o tempo total ao fechar o turno." : "";
      return '<section class="card hero"><p>' + title + '</p><strong class="big ' + tone(t.profit) + '">' + money(t.profit) + '</strong><div class="cols">' + metrics.map(([l, v]) => "<div><small>" + l + "</small><strong>" + v + "</strong></div>").join("") + "</div>" + (note ? '<p class="spaced">' + note + "</p>" : "") + "</section>";
    }
    let savedDate = "";
    function dailyPanel(rows, days) {
      const date = savedDate || today(), list = rows.filter((r) => r.date === date);
      const t = totals(days.filter((d) => d.date === date));
      const partial = list.some((r) => !r.legacy && r.fuel == null);
      const title = partial ? "Saldo parcial do dia" : "Lucro l\xEDquido do dia";
      return '<div class="row"><h1>' + (savedDate ? "Resumo do dia" : "Seu dia na pista") + "</h1><span>" + dateBR(date) + "</span>" + (date !== today() ? btn("Voltar para hoje", "p0") : "") + "</div>" + hero(t, title + " \xB7 " + list.length + (list.length === 1 ? " registro" : " registros"), "day") + (partial ? '<p class="note">H\xE1 corridas sem custo de combust\xEDvel. O saldo considera apenas os gastos informados.</p>' : "");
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
      return '<div class="note">' + short(selected) + " \xB7 " + (d ? "Lucro de <b>" + money(d.profit) + "</b> em " + (d.km == null ? "\u2014" : Math.round(d.km * 10) / 10) + " km \xB7 " + durationText(d.hours) : "Sem lan\xE7amentos") + "</div>";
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
        cells += btn(i, "day" + date, (d ? d.profit < 0 ? "loss" : "win" : "") + (picks.includes(by(date)) ? " on" : ""));
      }
      return '<section class="card stack"><div class="row">' + btn("\u2190", "prev") + "<b>" + month.split("-").reverse().join("/") + "</b>" + btn("\u2192", "next") + '</div><div class="cal">' + cells + "</div><small>Toque para incluir ou retirar da sele\xE7\xE3o. Verde \xB7 saldo positivo ou zero &nbsp; Vermelho \xB7 preju\xEDzo</small>" + details(days) + "</section>";
    }
    const dateBR = (d) => short(d) + "/" + d.slice(0, 4);
    const monday = (d) => shift(d, -(((/* @__PURE__ */ new Date(d + "T12:00Z")).getUTCDay() + 6) % 7));
    const uid = () => crypto.randomUUID?.() || Date.now() + "-" + Math.random();
    function pending(date, rows = records()) {
      return rows.filter((r) => r.date === date && r.batch && !read("closed." + r.batch, null));
    }
    function editable(r) {
      return !!(r && r.batch && !r.legacy && /^[a-zA-Z0-9-]{1,64}$/.test(r.id) && !read("closed." + r.batch, null));
    }
    function trip(r) {
      const t = totals(data([r], false));
      return '<div class="line"><div class="row"><b>' + apps[r.app] + "</b><small>" + dateBR(r.date) + " \xB7 " + money(t.gross) + '</small></div><div class="row"><span>Gasto ' + money(t.cost) + '</span><strong class="' + tone(t.profit) + '">Lucro ' + money(t.profit) + "</strong></div><small>" + (r.hours ? durationText(r.hours) + " \xB7 " + money(t.profit / r.hours) + "/h" : "Dura\xE7\xE3o n\xE3o informada") + (r.batch ? read("closed." + r.batch, null) ? " \xB7 Encerrado" : " \xB7 Aberto" : "") + "</small>" + (r.legacy ? "" : '<details class="spaced"><summary>Custo total por km \xB7 ' + ratio(cents(t.cost), knownKm(r)) + (r.fuel == null ? " \xB7 parcial" : "") + "</summary>" + breakdown(r, t) + "</details>") + (editable(r) ? btn("Editar corrida", "edit-" + r.id, "spaced") : "") + "</div>";
    }
    function ledger(rows) {
      return '<section class="card"><h2>Registros \xB7 ' + rows.length + "</h2><p>Gasto inclui taxas e despesas informadas. Cada registro anterior representa um dia inteiro.  Sem a dura\xE7\xE3o completa, o lucro por hora aparece como \u2014.</p>" + rows.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).map(trip).join("") + "</section>";
    }
    let closing = "";
    function shifts(rows) {
      const dates = [...new Set(rows.filter((r) => r.batch && !read("closed." + r.batch, null)).map((r) => r.date))].sort().reverse();
      return dates.map((date) => {
        const list = pending(date, rows), t = totals(data(list));
        return '<section class="card stack"><div class="row"><h2>Turno aberto \xB7 ' + dateBR(date) + '</h2><span class="badge">' + list.length + ' CORRIDA(S)</span></div><div class="cols"><div><small>Gastos</small><strong>' + money(t.cost) + "</strong></div><div><small>Lucro do turno</small><strong>" + money(t.profit) + '</strong></div></div><div class="row">' + btn("+ Corrida", "more" + date, "primary") + btn("Fechar turno", "close" + date) + "</div>" + (closing === date ? '<form id="close" class="note stack"><label>Dura\xE7\xE3o total do turno (opcional)' + durationInput("duration", null) + '</label><p>O total substitui a soma das dura\xE7\xF5es para calcular o lucro por hora do turno. Sem dura\xE7\xE3o completa, a m\xE9dia fica em branco.</p><div class="row">' + btn("Cancelar", "cancel") + '<button class="primary">Confirmar encerramento</button></div></form>' : "") + "<details><summary>Conferir e editar corridas</summary>" + list.slice().sort((a, b) => b.at - a.at).map(trip).join("") + "</details></section>";
      }).join("");
    }
    let mode = "day", picks = [today()];
    const by = (d, unit = mode) => unit === "week" ? monday(d) : unit === "month" ? d.slice(0, 7) : unit === "year" ? d.slice(0, 4) : d;
    const caption = (d) => mode === "week" ? dateBR(d) + " a " + dateBR(shift(d, 6)) : mode === "month" ? d.slice(5) + "/" + d.slice(0, 4) : mode === "year" ? d : dateBR(d);
    function report(rows, days) {
      const matches = (r) => picks.includes(by(r.date)), list = rows.filter(matches), subset = days.filter(matches), t = totals(subset);
      const filters = [["day", "Dias"], ["week", "Semanas"], ["month", "Meses"], ["year", "Anos"]];
      const hint = { day: "Escolha uma data", week: "Escolha um dia da semana desejada (seg. a dom.)", month: "Escolha o m\xEAs", year: "Escolha o ano" }[mode];
      const input = mode === "year" ? '<input type="number" min="1900" max="9999" required name="pick" value="' + by(today()) + '">' : '<input type="' + (mode === "month" ? "month" : "date") + '" name="pick" required value="' + (mode === "month" ? by(today()) : today()) + '">';
      const period = picks.map(caption).join(", ");
      const rank = apps.map((name, i) => ({ name, ...totals(data(list.filter((r) => r.app === i), false)) })).filter((x) => x.cost || x.gross).sort((a, b) => b.profit - a.profit);
      const msg = "FaturApp \xB7 " + period + "\nReceita " + money(t.gross) + "\nGastos " + money(t.cost) + "\nLucro " + money(t.profit) + "\nPor hora " + ratio(t.profit, t.hours);
      const closed = [...new Set(list.filter((r) => r.batch && read("closed." + r.batch, null)).map((r) => r.batch))];
      const closedHtml = closed.map((id) => {
        const rides = list.filter((r) => r.batch === id), v = totals(data(rides));
        return pair(dateBR(rides[0].date) + " \xB7 " + rides.length + " corrida(s)", money(v.profit) + " \xB7 " + ratio(v.profit, v.hours) + "/h");
      }).join("");
      return '<h1>Minha an\xE1lise</h1><section class="card stack"><div class="tabs">' + filters.map(([k, l]) => btn(l, "mode" + k, k === mode ? "on" : "")).join("") + '</div><form id="picker"><label>' + hint + input + '</label><div class="row">' + btn("Somente este per\xEDodo", "only") + '<button class="primary">Adicionar \xE0 sele\xE7\xE3o</button></div></form><div class="row">' + picks.map((d) => btn(caption(d) + " \xD7", "del" + d)).join("") + '</div><p>Toque em \xD7 para remover. Cada per\xEDodo entra uma \xFAnica vez.</p></section><div class="grid"><div class="stack">' + hero(t, "Lucro da sele\xE7\xE3o") + '<section class="card"><h2>Lucro por per\xEDodo</h2>' + picks.map((d) => pair(caption(d), money(totals(subset.filter((x) => by(x.date) === d)).profit))).join("") + '</section><section class="card"><h2>Lucro por aplicativo</h2>' + rank.map((r) => pair(r.name, money(r.profit) + " \xB7 " + ratio(r.profit, r.hours) + "/h")).join("") + "</section>" + (closedHtml ? '<section class="card"><h2>Turnos encerrados</h2>' + closedHtml + "</section>" : "") + ledger(list) + '</div><div class="stack">' + calendar(days) + '<section class="card"><h2>Extrato di\xE1rio</h2>' + subset.slice().reverse().map((d) => pair(dateBR(d.date), money(d.profit))).join("") + '</section><div class="row">' + btn("Imprimir / PDF", "pdf") + '<a class="btn primary" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' + encodeURIComponent(msg) + '">WhatsApp \u2197</a></div></div></div>';
    }
    function pick(only) {
      const f = $("#picker");
      if (!f.reportValidity()) return;
      const val = f.elements.pick.value;
      const d = mode === "week" ? monday(val) : val;
      picks = only ? [d] : [.../* @__PURE__ */ new Set([...picks, d])].sort();
      render();
    }
    const fresh = () => ({ ...rates(), pickup: null, distance: null, date: today(), v: 2, app: 0, gross: null, fee: 0, start: read("last", null), end: null, hours: null, fuel: null, service: null, extra: null });
    if (initial) {
      apply(initial);
      state = "Sincronizado";
    }
    let draft = read("draft", null) || fresh();
    if (typeof draft.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) draft.date = today();
    if (draft.v !== 2) {
      draft.app = [9, 7, 9, 8, 9][draft.app] ?? 0;
      draft.v = 2;
    }
    let editing = null;
    function beginEdit(id) {
      const r = read("row." + id, null);
      if (!editable(r)) {
        notify("Esta corrida n\xE3o est\xE1 mais aberta.");
        render();
        return;
      }
      editing = { row: r, previous: draft, step, origin: page };
      draft = {
        ...r,
        fuel: r.auto ? null : r.fuel,
        service: cents((r.service || 0) - (r.reserve || 0)),
        start: r.distance > 0 ? null : r.start,
        end: r.distance > 0 ? null : r.end
      };
      closing = "";
      page = 2;
      step = 0;
      render();
      scrollTo(0, 0);
    }
    function endEdit() {
      if (!editing) return;
      draft = editing.previous;
      step = editing.step;
      page = editing.origin;
      editing = null;
    }
    function updateRide() {
      const old = editing.row, k = "row." + old.id, current = read(k, null);
      if (!editable(current) || current.batch !== old.batch || current.revision !== old.revision) {
        endEdit();
        render();
        notify("Corrida alterada ou turno fechado. Confira o registro atual.");
        return;
      }
      const row = {
        ...resolved(draft),
        date: old.date,
        id: old.id,
        batch: old.batch,
        at: old.at,
        revision: uid(),
        parent: old.revision || "",
        base: read("out." + k, null) ? old.base || "" : old.revision || ""
      };
      if (!store(k, row)) return;
      if (!old.distance && !row.distance && old.end != null && old.end === read("last", null)) store("last", row.end);
      savedDate = old.date;
      endEdit();
      render();
      scrollTo(0, 0);
      notify("Corrida atualizada \xB7 Totais recalculados");
    }
    function wizard() {
      const labels2 = ["Receita", "Jornada", "Despesas", "Revis\xE3o"], r = draft;
      const sections = [
        '<label>Data<input type="date" name="date" ' + (editing ? "readonly" : "required") + ' max="' + today() + '" value="' + r.date + '"></label><label>Aplicativo (opcional)<select name="app">' + apps.slice(0, 10).map((a, i) => '<option value="' + i + '" ' + (i === r.app ? "selected" : "") + ">" + a + "</option>").join("") + "</select></label>" + field("Receita (R$)", "gross", r.gross) + field("Taxa do aplicativo (%)", "fee", r.fee, 0, 100).replace(" required", "") + "<p>Se j\xE1 recebeu o valor l\xEDquido, use taxa zero.</p>",
        field("Dist\xE2ncia da corrida (km)", "distance", r.distance, 0, 999999) + field("Km at\xE9 buscar, se ainda n\xE3o inclu\xEDdos", "pickup", r.pickup) + "<p>Ou use o hod\xF4metro abaixo, do in\xEDcio do deslocamento at\xE9 o fim da corrida. A dist\xE2ncia direta tem prioridade.</p><label>Dura\xE7\xE3o da corrida" + durationInput("hours", r.hours) + '</label><div class="cols">' + field("Km inicial", "start", r.start, 0, 9999999) + field("Km final", "end", r.end, 0, 9999999) + "</div><p>O \xFAltimo km final salvo aparece como sugest\xE3o.</p>",
        rateInputs(r) + "<p>Pre\xE7o, consumo e reserva ficam salvos neste dispositivo para as pr\xF3ximas corridas. Deixe a reserva em branco se j\xE1 incluiu a manuten\xE7\xE3o.</p>" + field("Manuten\xE7\xE3o adicional (R$)", "service", r.service) + field("Ped\xE1gio, estacionamento e outros (R$)", "extra", r.extra) + "<details " + (r.fuel != null ? "open" : "") + "><summary>J\xE1 sei o gasto com combust\xEDvel</summary>" + field("Combust\xEDvel em reais (substitui o c\xE1lculo)", "fuel", r.fuel) + "<p>Apague esse valor para voltar ao c\xE1lculo autom\xE1tico.</p></details>",
        "<div>" + pair("Data", short(r.date)) + pair("Aplicativo", apps[r.app]) + pair("Dura\xE7\xE3o", durationText(r.hours)) + pair("Taxa", (r.fee || 0) + "%") + pair("Receita", money(r.gross || 0)) + '<p class="spaced">Confira os custos e o resultado antes de salvar.</p></div>'
      ];
      return (editing ? '<div class="row"><h1>Editar corrida</h1>' + btn("Cancelar edi\xE7\xE3o", "cancelEdit") + "</div>" : "<h1>Nova corrida</h1>") + '<div class="grid"><form id="entry" class="card stack"><small>ETAPA ' + (step + 1) + ' DE 4</small><progress max="4" value="' + (step + 1) + '"></progress><h2>' + labels2[step] + "</h2>" + (step === 1 || step === 2 ? "<p>Opcional \xB7 Voc\xEA pode continuar sem preencher.</p>" + sections[step].replaceAll(" required", "") : sections[step]) + '<div class="row">' + (step ? btn("Voltar", "back") : btn("Ir \xE0 revis\xE3o", "quick")) + '<button class="primary">' + (step === 3 ? editing ? "Salvar altera\xE7\xF5es" : "Salvar corrida" : "Continuar") + '</button></div></form><div class="stack"><div id="summary"></div><p>S\xF3 os gastos informados entram no c\xE1lculo. Para lan\xE7ar s\xF3 o valor, toque em Ir \xE0 revis\xE3o. Salvar uma corrida mant\xE9m o turno aberto.</p></div></div>';
    }
    const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
    function kmText(n) {
      return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " km";
    }
    const knownKm = (r) => r.start != null && r.end != null ? cents(r.end - r.start) : 0;
    function rates() {
      const p = read("motor", {});
      return { price: p.price ?? null, eff: p.eff ?? null, wear: p.wear ?? null };
    }
    function resolved(r) {
      const direct = r.distance > 0;
      const km = direct ? cents(r.distance + (r.pickup || 0)) : knownKm(r);
      const auto = km > 0 && r.eff > 0 && r.price > 0 && r.fuel == null;
      const reserve = km > 0 && r.wear > 0 ? cents(km * r.wear) : 0;
      return {
        ...r,
        start: direct ? 0 : r.start,
        end: direct ? km : r.end,
        fuel: auto ? cents(km * r.price / r.eff) : r.fuel,
        auto,
        reserve,
        service: cents((r.service || 0) + reserve)
      };
    }
    function rateInputs(r) {
      return '<div class="cols">' + field("Pre\xE7o (R$/litro)", "price", r.price, 1e-3, 999, 1e-3) + field("Consumo (km/l)", "eff", r.eff, 0.01, 999) + "</div>" + field("Reserva de manuten\xE7\xE3o (R$/km)", "wear", r.wear, 0, 999, 1e-3);
    }
    function breakdown(r, t) {
      const km = Math.max(0, knownKm(r)), fee = cents(t.cost - (r.fuel || 0) - (r.service || 0) - (r.extra || 0));
      const partial = r.fuel == null;
      return '<div class="costs">' + pair("Dist\xE2ncia total", km > 0 ? kmText(km) : "\u2014") + pair("Combust\xEDvel" + (r.auto && r.eff > 0 ? " \xB7 " + (km / r.eff).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + " L" : ""), partial ? "\u2014" : money(r.fuel)) + pair("Manuten\xE7\xE3o e reserva", money(r.service || 0)) + pair("Outros gastos", money(r.extra || 0)) + pair("Custo por KM", ratio(cents(t.cost - fee), km)) + pair("Taxa do aplicativo", money(fee)) + pair("Custo total por km", ratio(cents(t.cost), km)) + pair("Gasto total", money(cents(t.cost))) + pair("Sobra l\xEDquida", money(cents(t.profit))) + (partial ? '<p class="note spaced">Resultado parcial \xB7 combust\xEDvel n\xE3o inclu\xEDdo. Informe dist\xE2ncia, pre\xE7o e consumo ou o gasto em reais.</p>' : "") + (!km ? "<p>Informe a dist\xE2ncia para calcular o custo por km.</p>" : "") + "</div>";
    }
    function summary() {
      const r = resolved(draft), t = totals([calculateDay([launch(r)])]);
      $("#summary").innerHTML = hero(t, r.fuel == null ? "Saldo parcial da corrida" : "Lucro l\xEDquido da corrida", "trip") + '<section class="card spaced"><h2>Custos desta corrida</h2>' + breakdown(r, t) + "</section>";
    }
    function ride() {
      const p = rates();
      return '<h1>Vale a corrida?</h1><div class="grid"><form id="ride" class="card stack">' + field("Valor ap\xF3s a taxa do app (R$)", "value", 25, 0) + '<div class="cols">' + field("Km at\xE9 buscar", "pickup", 2) + field("Km da corrida", "distance", 10, 0.01) + "</div>" + field("Tempo total em minutos", "minutes", 30, 1, 1440, 1) + rateInputs({ price: p.price ?? 6, eff: p.eff ?? 10, wear: p.wear ?? 0 }).replace('name="wear" type="number" inputmode="decimal" required', 'name="wear" type="number" inputmode="decimal"') + field("Outros gastos (R$)", "extra", 0).replace(" required", "") + field("Meta líquida por hora (R$) · opcional", "target", null, 0).replace(" required", ' placeholder="Ex. 25"') + '<p>Simula\xE7\xE3o com valores edit\xE1veis. Inclua a dist\xE2ncia at\xE9 a coleta s\xF3 uma vez.</p></form><section id="answer" aria-live="polite" aria-atomic="true"></section></div>';
    }
    function estimate() {
      const f = $("#ride"), v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, Number(x)]));
      if (!f.checkValidity()) {
        $("#answer").innerHTML = "<p>Confira os valores.</p>";
        return;
      }
      const r = resolved({ ...v, gross: v.value, fee: 0, app: 0, date: today(), hours: v.minutes / 60 }), t = totals([calculateDay([launch(r)])]);
      const hourly = Math.round(t.profit * 100 * 60 / v.minutes + 1e-7);
      const target = Math.round(v.target * 100);
      const gap = target - hourly;
      const severe = gap > 0 && gap * 4 >= target;
      const level = severe ? 'critical' : gap > 0 ? 'warning' : 'success';
      const heading = severe ? 'Muito abaixo da sua meta' : gap > 0 ? 'Abaixo da sua meta' : 'Meta atingida';
      const minimum = (Math.round(t.cost * 100) + Math.ceil(target * v.minutes / 60)) / 100;
      const notice = target > 0 ? '<div class="goalNotice '+level+'"><strong>'+(gap > 0 ? '⚠ ' : '✓ ')+heading+'</strong><b>'+money(hourly/100)+'/h</b><span>Meta de '+money(target/100)+'/h'+(gap>0?' · Faltam '+money(gap/100)+'/h':'')+'</span></div>' : '';
      const offer = target > 0 ? '<div class="card spaced">Oferta mínima após a taxa do app para atingir a meta <b>'+money(minimum)+'</b></div>' : '';
      $("#answer").innerHTML = notice + hero(t, t.profit < 0 ? 'Prejuízo estimado na corrida' : 'Valor líquido da corrida') + offer + '<section class="card spaced">' + breakdown(r, t) + "</section>";
    }
    function vehicle(rows) {
      const v = read("car", { odo: read("last", 0), oil: 0, tires: 0 }), g = read("goals", { daily: 220, monthly: 4500 });
      const due = (l, n) => pair(l, !n ? "Defina a km" : n > v.odo ? "Em " + (n - v.odo).toFixed(1) + " km" : n === v.odo ? "Hoje" : "Revis\xE3o atrasada");
      return '<h1>Ve\xEDculo e metas</h1><div class="grid"><form id="vehicle" class="card stack"><h2>Manuten\xE7\xE3o</h2>' + field("Hod\xF4metro atual (km)", "odo", v.odo, 0, 9999999) + field("Pr\xF3xima troca de \xF3leo (km)", "oil", v.oil, 0, 9999999) + field("Pr\xF3xima revis\xE3o de pneus (km)", "tires", v.tires, 0, 9999999) + '<button class="primary">Salvar manuten\xE7\xE3o</button><div>' + due("\xD3leo", v.oil) + due("Pneus", v.tires) + pair("Gasto no m\xEAs", money(inc(rows.filter((r) => r.date.startsWith(today().slice(0, 7))), "service"))) + '</div></form><div class="stack"><form id="goals" class="card stack"><h2>Metas de lucro</h2>' + field("Por dia (R$)", "daily", g.daily, 0.01) + field("Por m\xEAs (R$)", "monthly", g.monthly, 0.01) + '<button class="primary">Salvar metas</button></form><section id="conta" class="card stack"><h2>Minha conta</h2>' + btn("Lan\xE7ar corrida", "p2") + btn("An\xE1lise e relat\xF3rios", "p1") + '<a class="btn" href="/apoie">Apoiar o FaturApp \u2192</a>' + (initial?.admin ? '<a class="btn" href="/admin">Administra\xE7\xE3o \u2192</a>' : "") + btn("Sair da conta", "logout", "bad") + "</section></div></div>";
    }
    function render() {
      const rows = records(), days = data(rows), day = totals(days.filter((d) => d.date === today())), m = totals(days.filter((d) => d.date.startsWith(today().slice(0, 7))));
      if (location.hash && location.hash !== "#conta" && routes[page] !== location.hash.slice(1)) history.replaceState(null, "", "#" + routes[page]);
      $("nav").innerHTML = labels.map((l, i) => btn(icon(i) + l, "p" + i, i === 2 ? "add" : "")).join("");
      $("nav").children[page].setAttribute("aria-current", "page");
      view.innerHTML = [() => dailyPanel(rows, days) + shifts(rows) + (savedDate && savedDate !== today() ? "" : '<div class="grid">' + goals(day.profit, m.profit) + graph(days) + '</div><section class="card">' + insights(days, 7) + '</section><div class="row card"><div><p>Lucro do m\xEAs</p><h2>' + money(m.profit) + "</h2></div>" + btn("Nova corrida +", "p2", "primary") + "</div>"), () => report(rows, days), wizard, ride, () => vehicle(rows)][page]() + '<p class="foot" id="connection"></p>';
      if (page === 2) {
        summary();
        if (step === 3) $("#entry").insertBefore($("#summary"), $("#entry").lastElementChild);
      }
      if (page === 3) estimate();
      statusLine();
    }
    function statusLine() {
      const el = $("#connection");
      if (el) el.textContent = navigator.onLine ? state : "Sem internet \xB7 Salvo neste dispositivo";
    }
    function durationText(hours) {
      if (hours == null || !Number.isFinite(hours)) return "\u2014";
      const total = Math.round(hours * 60), h = Math.floor(total / 60), m = pad(total % 60);
      return h ? h + "hr e " + m + " min" : "0:" + m + " min";
    }
    function durationInput(name, hours) {
      const total = Math.round((hours || 0) * 60);
      const digits = total ? String(Math.floor(total / 60) * 100 + total % 60) : "";
      const text = digits ? durationText(hours) : "";
      return '<input type="text" inputmode="numeric" autocomplete="off" name="' + name + '" data-clock="' + digits + '" value="' + text + '" placeholder="40 ou 120" aria-describedby="time-' + name + '"><small id="time-' + name + '">Digite 40 para 0:40 min ou 120 para 1hr e 20 min.</small>';
    }
    function setClock(el, input) {
      const digits = input.replace(/^0+(?=\d)/, "");
      el.dataset.clock = digits;
      const n = Number(digits), total = Math.floor(n / 100) * 60 + n % 100;
      const invalid = digits.length > 4 || total > 1440;
      const hours = invalid || !digits || !total ? null : total / 60;
      el.setCustomValidity(invalid ? "Informe uma dura\xE7\xE3o de at\xE9 24 horas." : digits && !total ? "Informe pelo menos 1 minuto ou deixe em branco." : "");
      el.value = invalid ? digits : digits ? durationText(total / 60) : "";
      el.dataset.hours = hours == null ? "" : String(hours);
      el.setSelectionRange(el.value.length, el.value.length);
      if (el.name === "hours") {
        draft.hours = hours;
        if (!editing) store("draft", draft);
        summary();
      }
    }
    view.addEventListener("beforeinput", (e) => {
      const el = e.target;
      if (!el.matches("input[data-clock]") || !e.cancelable) return;
      const selected2 = el.selectionStart !== el.selectionEnd;
      const old = selected2 ? "" : el.dataset.clock;
      if (e.inputType.startsWith("delete")) {
        e.preventDefault();
        setClock(el, old.slice(0, -1));
      } else if (e.inputType.startsWith("insert") && typeof e.data === "string") {
        e.preventDefault();
        const digits = e.data.replace(/\D/g, "");
        if (digits) setClock(el, (old + digits).slice(0, 5));
      }
    });
    view.addEventListener("click", (e) => {
      if (e.target.matches("input[data-clock]")) e.target.select();
    });
    view.oninput = (e) => {
      if (e.target.matches("input[data-clock]")) {
        setClock(e.target, e.target.value.replace(/\D/g, ""));
        return;
      }
      if (page === 3) estimate();
      if (page !== 2) return;
      const el = e.target;
      if (el.name === "date" && !el.value) {
        draft.date = "";
        return;
      }
      draft[el.name] = el.name === "date" ? el.value : el.value === "" ? null : Number(el.value);
      if (!editing) store("draft", draft);
      summary();
    };
    view.onsubmit = (e) => {
      e.preventDefault();
      const form = e.target;
      if (form.id === "ride") return;
      if (form.id === "picker") {
        pick(false);
        return;
      }
      if (form.id === "close") {
        const rides = pending(closing);
        if (!rides.length) {
          render();
          return;
        }
        const hours = Number(form.elements.duration.dataset.hours) || null;
        if (!store("closed." + rides[0].batch, { hours, at: Date.now() })) return;
        mode = "day";
        picks = [closing];
        selected = closing;
        month = closing.slice(0, 7);
        closing = "";
        page = 1;
        render();
        scrollTo(0, 0);
        notify("Turno encerrado");
        return;
      }
      if (form.id === "entry") {
        if ((step === 1 || step === 3) && draft.pickup > 0 && !draft.distance) {
          step = 1;
          render();
          notify("Informe a dist\xE2ncia da corrida ou limpe os km at\xE9 buscar.");
          return;
        }
        if ((step === 1 || step === 3) && !draft.distance && draft.end != null && draft.start != null && draft.end < draft.start) {
          notify("Km final menor que o inicial.");
          return;
        }
        if (step < 3) step++;
        else {
          if (editing) {
            updateRide();
            return;
          }
          const id = uid();
          const batch = pending(draft.date)[0]?.batch || uid();
          if (!store("row." + id, { ...resolved(draft), id, batch, at: Date.now() })) return;
          store("motor", { price: draft.price ?? null, eff: draft.eff ?? null, wear: draft.wear ?? null });
          if (draft.distance > 0) store("last", null);
          else if (draft.end != null) store("last", draft.end);
          const car = read("car", null);
          if (!draft.distance && car && draft.end > car.odo) store("car", { ...car, odo: draft.end });
          savedDate = draft.date;
          draft = fresh();
          store("draft", draft);
          page = step = 0;
          notify("Corrida salva \xB7 Turno aberto");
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
      if (a.startsWith("edit-")) {
        beginEdit(a.slice(5));
        return;
      }
      if (a === "cancelEdit") {
        endEdit();
        render();
        scrollTo(0, 0);
        return;
      }
      if (editing && (a === "conta" || /^p[0-4]$/.test(a))) {
        if (a === "p2" || !confirm("Descartar as altera\xE7\xF5es desta corrida?")) return;
        endEdit();
      }
      let top = false;
      if (a === "p0") savedDate = "";
      if (a === "logout") {
        if (!navigator.onLine || Object.keys(localStorage).some((k) => k.startsWith(key + "out."))) {
          notify("Conecte-se e aguarde a sincroniza\xE7\xE3o antes de sair.");
          sync();
          return;
        }
        if (confirm("Sair da sua conta do FaturApp?")) {
          const form = document.createElement("form");
          form.method = "post";
          form.action = "/api/painel/sair";
          document.body.append(form);
          form.submit();
        }
        return;
      }
      if (a === "conta") {
        page = 4;
        closing = "";
      }
      if (/^p[0-4]$/.test(a)) {
        page = +a[1];
        top = true;
      }
      if (a === "goals") {
        page = 4;
        top = true;
      }
      if (a === "quick") {
        if (!$("#entry").reportValidity()) return;
        step = !draft.distance && draft.end != null && draft.start != null && draft.end < draft.start ? 1 : 3;
        top = true;
      }
      if (a === "back") step = Math.max(0, step - 1);
      if (a.startsWith("more")) {
        draft.date = a.slice(4);
        page = 2;
        step = 0;
        top = true;
      }
      if (a.startsWith("close")) closing = a.slice(5);
      if (a === "cancel") closing = "";
      if (a.startsWith("mode")) {
        mode = a.slice(4);
        picks = [by(today())];
      }
      if (a.startsWith("del")) picks = picks.filter((x) => x !== a.slice(3));
      if (a === "only") {
        pick(true);
        return;
      }
      if (a.startsWith("day")) {
        selected = a.slice(3);
        if (page === 1) {
          const d = by(selected);
          picks = picks.includes(d) ? picks.filter((x) => x !== d) : [...picks, d].sort();
        }
      }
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
      if (a === "conta" || /^p[0-4]$/.test(a)) history.replaceState(null, "", "#" + (a === "conta" ? "conta" : routes[page]));
      if (a === "conta") $("#conta").scrollIntoView({ block: "center" });
      if (top) scrollTo(0, 0);
      if (a === "goals") $("#goals").scrollIntoView();
    });
    window.addEventListener("storage", (e) => {
      if (e.key?.startsWith(key) && !e.key.startsWith(key + "out.") && !closing) {
        theme();
        if (page < 2 && !closing) render();
      }
    });
    window.addEventListener("offline", statusLine);
    window.addEventListener("online", () => {
      if (page < 2 && !closing) render();
      else statusLine();
    });
    render();
    function followHash() {
      endEdit();
      page = fromHash();
      closing = "";
      render();
      if (location.hash === "#conta") $("#conta").scrollIntoView({ block: "center" });
      else scrollTo(0, 0);
    }
    window.addEventListener("hashchange", followHash);
    if (location.hash === "#conta") followHash();
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      let reload = function() {
        if (reloading) return;
        reloading = true;
        location.reload();
      }, busy = function() {
        return page === 2 || closing || edited || document.querySelector("dialog[open]");
      }, offer = function(apply2) {
        if (!busy() && !postponed) {
          apply2();
          return;
        }
        notice.hidden = false;
        notice.style.display = "flex";
        notice.innerHTML = '<strong>Atualiza\xE7\xE3o dispon\xEDvel</strong><p>Salve o que estiver preenchendo antes de atualizar.</p><button>Depois</button><button class="primary">Atualizar agora</button>';
        notice.querySelector("button").onclick = () => {
          postponed = true;
          notice.style.display = "none";
          notice.hidden = true;
        };
        notice.querySelector(".primary").onclick = () => {
          accepted = true;
          edited = false;
          postponed = false;
          apply2();
        };
      };
      const sw = navigator.serviceWorker;
      let accepted = false, controlled = !!sw.controller, reloading = false, edited = false, postponed = false;
      const notice = document.createElement("aside");
      notice.className = "card row";
      notice.setAttribute("role", "status");
      notice.style.cssText = "position:sticky;top:0;z-index:5;max-width:990px;margin:auto";
      notice.hidden = true;
      notice.style.display = "none";
      document.body.prepend(notice);
      view.addEventListener("input", () => {
        edited = true;
      });
      view.addEventListener("submit", () => {
        if (page === 0 || page === 1) edited = false;
      });
      sw.addEventListener("controllerchange", () => {
        if (controlled) {
          if (accepted) reload();
          else offer(reload);
        }
        controlled = true;
      });
      sw.register("/sw-painel.js", { updateViaCache: "none" }).then((reg) => {
        function ready() {
          if (reg.waiting && sw.controller) offer(() => reg.waiting ? reg.waiting.postMessage("activate") : reload());
        }
        function observe() {
          const worker = reg.installing;
          if (worker) worker.addEventListener("statechange", () => {
            if (worker.state === "installed") ready();
          });
        }
        reg.addEventListener("updatefound", observe);
        observe();
        ready();
        function check() {
          if (navigator.onLine && !document.hidden) {
            if (reg.waiting) ready();
            else reg.update().catch(() => {
            });
          }
        }
        document.addEventListener("visibilitychange", check);
        window.addEventListener("online", check);
        window.addEventListener("pageshow", (e) => {
          if (e.persisted) check();
        });
        setInterval(check, 15 * 60 * 1e3);
      }).catch(() => notify("N\xE3o foi poss\xEDvel ativar o modo offline."));
    }
    function resume() {
      if (currentDevice() !== owner) {
        document.body.textContent = "Verificando sua sess\xE3o\u2026";
        location.reload();
        return;
      }
      sync(true);
    }
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) resume();
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) resume();
    });
    setInterval(() => {
      if (!document.hidden) sync();
    }, 6e4);
    if (!initial || Object.keys(localStorage).some((k) => k.startsWith(key + "out."))) sync();
  }
  boot().catch(() => {
    document.querySelector("main").innerHTML = '<p>N\xE3o foi poss\xEDvel carregar o painel.</p><a href="/painel/index.html">Tentar novamente</a>';
  });
})();

