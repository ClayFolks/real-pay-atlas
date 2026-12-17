import React, { useEffect, useMemo, useState } from "react";
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";

import citiesData from "./data/cities.json";
import presetsData from "./data/presets.json";
import fallbackRatesData from "./data/fallback-rates.json";
import {
  compareOffers,
  evaluateOffer,
  formatMoney,
  formatPct,
  formatUsd,
} from "./src/calc";
import { loadRates } from "./src/fx";

const TABS = [
  { id: "compare", label: "Compare" },
  { id: "explorer", label: "Explorer" },
  { id: "lifestyle", label: "Lifestyle" },
  { id: "saved", label: "Saved" },
];

const REGIONS = ["ALL", "US", "Europe", "Asia-Pacific", "Americas"];

export default function App() {
  const [tab, setTab] = useState("compare");
  const [cityAId, setCityAId] = useState("nyc");
  const [salaryA, setSalaryA] = useState("125000");
  const [cityBId, setCityBId] = useState("austin");
  const [salaryB, setSalaryB] = useState("105000");
  const [lifestyle, setLifestyle] = useState({
    housing: "oneBed",
    commute: "transit",
    dining: "balanced",
    savingsTargetUsd: 1500,
  });
  const [fx, setFx] = useState({
    status: "fallback",
    source: fallbackRatesData.source,
    date: fallbackRatesData.date,
    rates: Object.assign({ USD: 1 }, fallbackRatesData.rates),
  });
  const [search, setSearch] = useState("");
  const [region, setRegion] = useState("ALL");
  const [saved, setSaved] = useState([]);

  useEffect(() => {
    let active = true;
    loadRates(fallbackRatesData).then((bundle) => {
      if (active) setFx(bundle);
    });
    return () => {
      active = false;
    };
  }, []);

  const cityA = useMemo(
    () => citiesData.find((c) => c.id === cityAId) || citiesData[0],
    [cityAId]
  );
  const cityB = useMemo(
    () => citiesData.find((c) => c.id === cityBId) || citiesData[1],
    [cityBId]
  );

  const cmp = useMemo(() => {
    const salA = Math.max(0, Number(salaryA) || 0);
    const salB = Math.max(0, Number(salaryB) || 0);
    return compareOffers(cityA, salA, cityB, salB, lifestyle, fx.rates);
  }, [cityA, salaryA, cityB, salaryB, lifestyle, fx]);

  const explorerRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return citiesData
      .filter((c) => region === "ALL" || c.region === region)
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.country.toLowerCase().includes(q) ||
          c.currency.toLowerCase().includes(q)
      )
      .map((city) => ({
        city,
        ev: evaluateOffer(city, city.medianSalary, lifestyle, fx.rates),
      }))
      .sort((a, b) => b.ev.monthlyLeftoverUsd - a.ev.monthlyLeftoverUsd);
  }, [search, region, lifestyle, fx]);

  function applyPreset(preset) {
    setCityAId(preset.offerA.cityId);
    setSalaryA(String(preset.offerA.salary));
    setCityBId(preset.offerB.cityId);
    setSalaryB(String(preset.offerB.salary));
    setLifestyle({ ...preset.lifestyle });
    setTab("compare");
  }

  function saveCurrent() {
    const entry = {
      id: "m-" + Date.now(),
      label: cityA.name + " vs. " + cityB.name,
      cityAId,
      salaryA,
      cityBId,
      salaryB,
      lifestyle: { ...lifestyle },
    };
    setSaved((prev) => [entry, ...prev]);
    setTab("saved");
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.title}>Real Pay Atlas</Text>
        <View style={[styles.badge, fx.status === "live" ? styles.badgeLive : styles.badgeFallback]}>
          <Text style={styles.badgeText}>
            {fx.status === "live" ? "Live FX · " + fx.date : "Offline FX · " + fx.date}
          </Text>
        </View>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyPad}>
        {tab === "compare" && (
          <View>
            <View style={styles.verdictCard}>
              <Text style={styles.verdictKicker}>PURCHASING-POWER VERDICT</Text>
              <Text style={styles.verdictTitle}>
                {cmp.summary.winner === "tie"
                  ? "Virtually tied in monthly surplus"
                  : (cmp.summary.winner === "A" ? cityA.name : cityB.name) +
                    " leads by " +
                    formatUsd(Math.abs(cmp.summary.monthlyDiffUsd)) +
                    "/mo"}
              </Text>
              <Text style={styles.verdictSub}>
                Equivalent in {cityB.name}:{" "}
                {formatMoney(cmp.equivalentAInB.targetSalaryLocal, cityB.currency, cityB.symbol)}/yr
              </Text>
            </View>

            <View style={[styles.card, styles.cardA]}>
              <Text style={styles.offerLabel}>OFFER A · {cityA.name} ({cityA.currency})</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={salaryA}
                onChangeText={setSalaryA}
                placeholder="Annual gross salary"
              />
              <View style={styles.metricRow}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Leftover</Text>
                  <Text style={styles.metricVal}>{formatUsd(cmp.offerA.monthlyLeftoverUsd)}/mo</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Eff. Tax</Text>
                  <Text style={styles.metricVal}>{formatPct(cmp.offerA.effectiveTaxRate)}</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Rent Hours</Text>
                  <Text style={styles.metricVal}>{cmp.offerA.hoursToPayRent.toFixed(1)}h</Text>
                </View>
              </View>
            </View>

            <View style={[styles.card, styles.cardB]}>
              <Text style={styles.offerLabel}>OFFER B · {cityB.name} ({cityB.currency})</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={salaryB}
                onChangeText={setSalaryB}
                placeholder="Annual gross salary"
              />
              <View style={styles.metricRow}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Leftover</Text>
                  <Text style={styles.metricVal}>{formatUsd(cmp.offerB.monthlyLeftoverUsd)}/mo</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Eff. Tax</Text>
                  <Text style={styles.metricVal}>{formatPct(cmp.offerB.effectiveTaxRate)}</Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Rent Hours</Text>
                  <Text style={styles.metricVal}>{cmp.offerB.hoursToPayRent.toFixed(1)}h</Text>
                </View>
              </View>
            </View>

            <TouchableOpacity style={styles.primaryBtn} onPress={saveCurrent}>
              <Text style={styles.primaryBtnText}>Save This Comparison</Text>
            </TouchableOpacity>
          </View>
        )}

        {tab === "explorer" && (
          <View>
            <TextInput
              style={styles.input}
              value={search}
              onChangeText={setSearch}
              placeholder="Search city, country, or currency..."
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillRow}>
              {REGIONS.map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.pill, region === r && styles.pillActive]}
                  onPress={() => setRegion(r)}
                >
                  <Text style={[styles.pillText, region === r && styles.pillTextActive]}>{r}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {explorerRows.map(({ city, ev }) => (
              <View key={city.id} style={styles.card}>
                <Text style={styles.cityTitle}>
                  {city.name}, {city.country} ({city.currency})
                </Text>
                <Text style={styles.citySub}>
                  Median: {formatMoney(city.medianSalary, city.currency, city.symbol)} · Tax{" "}
                  {formatPct(ev.effectiveTaxRate)} · Leftover {formatUsd(ev.monthlyLeftoverUsd)}/mo
                </Text>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.smallBtn}
                    onPress={() => {
                      setCityAId(city.id);
                      setSalaryA(String(city.medianSalary));
                      setTab("compare");
                    }}
                  >
                    <Text style={styles.smallBtnText}>Set as A</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.smallBtn}
                    onPress={() => {
                      setCityBId(city.id);
                      setSalaryB(String(city.medianSalary));
                      setTab("compare");
                    }}
                  >
                    <Text style={styles.smallBtnText}>Set as B</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {tab === "lifestyle" && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Housing Tier</Text>
            <View style={styles.pillRowWrap}>
              {["roommate", "studio", "oneBed"].map((h) => (
                <TouchableOpacity
                  key={h}
                  style={[styles.pill, lifestyle.housing === h && styles.pillActive]}
                  onPress={() => setLifestyle((prev) => ({ ...prev, housing: h }))}
                >
                  <Text style={[styles.pillText, lifestyle.housing === h && styles.pillTextActive]}>
                    {h === "roommate" ? "Roommate" : h === "studio" ? "Studio" : "1-Bedroom"}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Commute Mode</Text>
            <View style={styles.pillRowWrap}>
              {["transit", "car"].map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.pill, lifestyle.commute === m && styles.pillActive]}
                  onPress={() => setLifestyle((prev) => ({ ...prev, commute: m }))}
                >
                  <Text style={[styles.pillText, lifestyle.commute === m && styles.pillTextActive]}>
                    {m === "transit" ? "Public Transit" : "Car"}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Dining Habits</Text>
            <View style={styles.pillRowWrap}>
              {["cook", "balanced", "dineOut"].map((d) => (
                <TouchableOpacity
                  key={d}
                  style={[styles.pill, lifestyle.dining === d && styles.pillActive]}
                  onPress={() => setLifestyle((prev) => ({ ...prev, dining: d }))}
                >
                  <Text style={[styles.pillText, lifestyle.dining === d && styles.pillTextActive]}>
                    {d === "cook" ? "Mostly Cook" : d === "balanced" ? "Balanced" : "Dine Out"}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {tab === "saved" && (
          <View>
            <Text style={styles.sectionTitle}>Starter Scenarios</Text>
            {presetsData.map((p) => (
              <TouchableOpacity key={p.id} style={styles.card} onPress={() => applyPreset(p)}>
                <Text style={styles.cityTitle}>{p.title}</Text>
                <Text style={styles.citySub}>{p.subtitle}</Text>
              </TouchableOpacity>
            ))}

            <Text style={styles.sectionTitle}>Saved Comparisons ({saved.length})</Text>
            {saved.length === 0 ? (
              <Text style={styles.citySub}>Tap "Save This Comparison" on the Compare tab to add one.</Text>
            ) : (
              saved.map((item) => (
                <View key={item.id} style={styles.card}>
                  <Text style={styles.cityTitle}>{item.label}</Text>
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={styles.smallBtn}
                      onPress={() => {
                        setCityAId(item.cityAId);
                        setSalaryA(item.salaryA);
                        setCityBId(item.cityBId);
                        setSalaryB(item.salaryB);
                        setLifestyle(item.lifestyle);
                        setTab("compare");
                      }}
                    >
                      <Text style={styles.smallBtnText}>Load</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.smallBtn}
                      onPress={() => setSaved((prev) => prev.filter((x) => x.id !== item.id))}
                    >
                      <Text style={styles.smallBtnText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.id}
            style={[styles.tabBtn, tab === t.id && styles.tabBtnActive]}
            onPress={() => setTab(t.id)}
          >
            <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f4f6f9" },
  header: {
    backgroundColor: "#0f172a",
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { color: "#ffffff", fontSize: 18, fontWeight: "700" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeLive: { backgroundColor: "#065f46" },
  badgeFallback: { backgroundColor: "#92400e" },
  badgeText: { color: "#ffffff", fontSize: 11, fontWeight: "600" },
  body: { flex: 1 },
  bodyPad: { padding: 14, paddingBottom: 28 },
  verdictCard: {
    backgroundColor: "#0f172a",
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  verdictKicker: { color: "#5eead4", fontSize: 11, fontWeight: "700", letterSpacing: 0.6 },
  verdictTitle: { color: "#ffffff", fontSize: 18, fontWeight: "700", marginTop: 4 },
  verdictSub: { color: "#cbd5e1", fontSize: 13, marginTop: 4 },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cardA: { borderTopWidth: 4, borderTopColor: "#0d9488" },
  cardB: { borderTopWidth: 4, borderTopColor: "#2563eb" },
  offerLabel: { fontSize: 12, fontWeight: "700", color: "#475569", marginBottom: 8 },
  input: {
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 10,
  },
  metricRow: { flexDirection: "row", gap: 8 },
  metricBox: { flex: 1, backgroundColor: "#f8fafc", borderRadius: 8, padding: 8 },
  metricLabel: { fontSize: 11, color: "#64748b", fontWeight: "600" },
  metricVal: { fontSize: 14, color: "#0f172a", fontWeight: "700", marginTop: 2 },
  primaryBtn: {
    backgroundColor: "#0f172a",
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: "center",
  },
  primaryBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 15 },
  pillRow: { marginBottom: 12 },
  pillRowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#e2e8f0",
    marginRight: 8,
  },
  pillActive: { backgroundColor: "#0f172a" },
  pillText: { color: "#334155", fontWeight: "600", fontSize: 13 },
  pillTextActive: { color: "#ffffff" },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: "#0f172a", marginBottom: 8 },
  cityTitle: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  citySub: { fontSize: 13, color: "#475569", marginTop: 3 },
  actionRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  smallBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingVertical: 7,
    alignItems: "center",
  },
  smallBtnText: { fontWeight: "700", fontSize: 13, color: "#0f172a" },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderColor: "#e2e8f0",
  },
  tabBtn: { flex: 1, paddingVertical: 12, alignItems: "center" },
  tabBtnActive: { borderTopWidth: 3, borderTopColor: "#0d9488" },
  tabText: { fontSize: 12, fontWeight: "600", color: "#64748b" },
  tabTextActive: { color: "#0f172a", fontWeight: "700" },
});
