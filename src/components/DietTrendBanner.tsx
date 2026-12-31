import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { profileTargets } from '../lib/nutrition';
import { type DietTrend, dietTrend, localDateKey } from '../lib/progress';
import { supabase } from '../lib/supabase';
import { colors, radius, space } from '../lib/theme';
import type { Profile } from '../lib/types';

/** Meals from the last 15 days, enough for this week vs last week. */
export async function loadDietTrend(profile: Profile | null): Promise<DietTrend | null> {
  const targets = profileTargets(profile);
  if (!targets) return null;
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - 15);
  const { data } = await supabase
    .from('meal_logs')
    .select('eaten_at, calories, protein_g, carbs_g, fat_g')
    .gte('eaten_at', since.toISOString())
    .order('eaten_at', { ascending: true })
    .limit(500);
  return dietTrend(data ?? [], targets);
}

/** The banner is shown once per day per direction, until dismissed. */
const seenKey = (direction: string) => `spotter.dietTrendSeen.${localDateKey(new Date())}.${direction}`;

/**
 * In-app notice on the Coach tab when the diet has clearly improved or slipped
 * compared with the week before. Works the same on the website and the phone.
 */
export function DietTrendBanner({ profile }: { profile: Profile | null }) {
  const [trend, setTrend] = useState<DietTrend | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    let active = true;
    loadDietTrend(profile).then(async (t) => {
      if (!active || !t || (t.direction !== 'improving' && t.direction !== 'worsening')) return;
      const seen = await AsyncStorage.getItem(seenKey(t.direction));
      if (!active) return;
      setTrend(t);
      setHidden(Boolean(seen));
    });
    return () => {
      active = false;
    };
  }, [profile]);

  if (!trend || hidden) return null;
  const good = trend.direction === 'improving';

  function dismiss() {
    setHidden(true);
    if (trend) AsyncStorage.setItem(seenKey(trend.direction), '1');
  }

  return (
    <View style={[styles.banner, { borderColor: good ? colors.accent : colors.warn }]}>
      <Pressable style={{ flex: 1 }} onPress={() => router.navigate('/progress')}>
        <Text style={[styles.title, { color: good ? colors.accent : colors.warn }]}>
          {good ? '📈 Diet improving' : '📉 Diet slipping'}
        </Text>
        <Text style={styles.text}>{trend.headline}</Text>
        <Text style={styles.link}>See your progress →</Text>
      </Pressable>
      <Pressable onPress={dismiss} hitSlop={10} accessibilityLabel="Dismiss">
        <Text style={styles.close}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: space.md,
    margin: space.md,
    marginBottom: 0,
    padding: space.md,
    borderWidth: 1,
    borderRadius: radius.md,
    backgroundColor: colors.card,
  },
  title: { fontSize: 15, fontWeight: '800' },
  text: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: 2 },
  link: { color: colors.muted, fontSize: 13, fontWeight: '700', marginTop: space.xs },
  close: { color: colors.muted, fontSize: 16, fontWeight: '700' },
});
