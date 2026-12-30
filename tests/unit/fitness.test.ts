import { describe, expect, it } from 'vitest';
import { NOBODY, readBody, targetsFor } from '../../shared/body.ts';
import { checkMeals, forbidden, readFood, sumOf, writeFood, type Meal } from '../../shared/meals.ts';
import { parseNote } from '../../shared/parse.ts';
import { checkTraining, isSameExercise, nextAim, planOn, readExercise, readLogged, readTraining, setsByMuscle, writeExercise, writeLogged, writeTraining, type TrainingDay } from '../../shared/training.ts';

const settings = { folders: { templates: 'Templates' } } as never;

describe('what somebody says about their body', () => {
  it.each([
    ["I'm 19 years old, I weigh 170 pounds and I'm 5 foot 10", { age: 19, weight: 77.1, height: 177.8 }],
    ["I'm a 20 year old guy, 180 cm, my weight is 82.5 kilos", { age: 20, sex: 'male', height: 180, weight: 82.5 }],
    ["I'm 5'11 and 180 pounds and I want to get shredded", { height: 180.3, weight: 81.6, goal: 'cut' }],
    ['I can train four days a week and want to put on muscle', { sessions: 4, goal: 'gain' }],
    ['I benched 80 kilos today', {}],
    ["I'm 20 minutes late", {}],
    ["I'm 20 years old, male, 180 cm and 80 kilos", { age: 20, sex: 'male', height: 180, weight: 80 }],
    ["I'm 19 and I bench 135 pounds", { age: 19 }],
    ["I'm in for 45 pounds of trouble", {}],
  ])('reads "%s"', (said, body) => {
    expect(readBody(said)).toEqual(body);
  });
});

describe('calories and protein', () => {
  const me = { ...NOBODY, weight: 80, height: 180, age: 20, sex: 'male' as const, goal: 'cut' as const, sessions: 4 };
  it('are less for somebody who cuts, but never less than the body needs at rest', () => {
    expect(targetsFor(me)).toEqual({ kcal: 2250, stay: 2750, protein: [130, 175], goal: 'cut', careful: null });
    expect(targetsFor({ ...me, goal: 'gain' })!.kcal).toBe(3000);
    expect(targetsFor({ ...me, weight: 50, height: 150, sex: 'female', sessions: 2 })!.kcal).toBeGreaterThanOrEqual(1300);
    expect(targetsFor({ ...me, weight: null })).toBeNull();
  });
  it('are never cut for somebody young or light', () => {
    expect(targetsFor({ ...me, age: 16 })).toMatchObject({ goal: 'keep', careful: expect.stringContaining('under 18') as string });
    expect(targetsFor({ ...me, weight: 60 })).toMatchObject({ goal: 'keep', careful: expect.stringContaining('light') as string });
  });
});

const DAYS: TrainingDay[] = [
  { day: 1, name: 'Push', exercises: [{ name: 'Bench press', sets: 4, reps: '6-8', rest: 150, note: null }, { name: 'Overhead press', sets: 3, reps: '8-10', rest: 120, note: 'slowly' }, { name: 'Dips', sets: 3, reps: '8-12', rest: null, note: null }] },
  { day: 3, name: 'Pull', exercises: [{ name: 'Barbell row', sets: 4, reps: '8-10', rest: 120, note: null }, { name: 'Pull-ups', sets: 4, reps: '6-10', rest: 120, note: null }, { name: 'Plank', sets: 3, reps: '45 s', rest: 60, note: null }] },
  { day: 5, name: 'Legs', exercises: [{ name: 'Squat', sets: 4, reps: '6-8', rest: 180, note: null }, { name: 'Romanian deadlift', sets: 3, reps: '8-10', rest: 120, note: null }, { name: 'Leg curl', sets: 3, reps: '12', rest: 60, note: null }] },
];

describe('training', () => {
  it('comes back from a note as it was written', () => {
    for (const one of DAYS.flatMap(({ exercises }) => exercises)) expect(readExercise(writeExercise(one))).toEqual(one);
    const note = parseNote({ path: 'Fitness/Plan.md', content: `---\ntype: training\nstatus: active\n---\n\n${writeTraining(DAYS)}`, created: 0, modified: 0, rev: '', areas: [] });
    const [plan] = readTraining([note], settings);
    expect(plan).toMatchObject({ active: true, title: 'Plan', days: DAYS });
    expect(planOn(plan, '2031-04-09')?.name).toBe('Pull');
    expect(planOn(plan, '2031-04-10')).toBeNull();
  });

  it('is checked for rest, balance and size', () => {
    expect(checkTraining(DAYS, 3)).toEqual([]);
    expect(checkTraining(DAYS, 4).join()).toContain('4 days');
    expect(checkTraining([DAYS[0]!], null).join()).toMatch(/back.*legs/);
    expect(checkTraining(Array.from({ length: 7 }, (_, day) => ({ ...DAYS[0]!, day })), null)[0]).toContain('no day of rest');
    expect(setsByMuscle(DAYS)).toMatchObject({ chest: 7, back: 9.5, legs: 10, core: 3 });
  });

  it('says what to try next', () => {
    const bench = DAYS[0]!.exercises[0]!;
    const done = (reps: number[], weight: number | null = 60): ReturnType<typeof readLogged> => readLogged(writeLogged({ day: '2031-04-01', name: 'bench presses', unit: 'kg', sets: reps.map((one) => ({ weight, reps: one })) }));
    expect(nextAim(bench, [done([8, 8, 8])!], '2031-04-07')).toMatch(/^Go up to 62.5 kg/);
    expect(nextAim(bench, [done([8, 7, 6])!], '2031-04-07')).toMatch(/^Stay at 60 kg/);
    expect(nextAim(bench, [done([4, 3, 3])!], '2031-04-07')).toMatch(/^Take 55 kg/);
    expect(nextAim(bench, [], '2031-04-07')).toBeNull();
    expect(isSameExercise('Barbell bench press', 'bench press')).toBe(true);
    expect(isSameExercise('Row', 'Bench press')).toBe(false);
  });
});

describe('meals', () => {
  const food = (what: string, protein: number, carbs: number, fat: number) => ({ what, protein, carbs, fat, kcal: protein * 4 + carbs * 4 + fat * 9 });
  const day: Meal[] = [
    { name: 'Breakfast', time: '08:00', foods: [food('3 eggs and 2 slices of toast', 25, 60, 20)] },
    { name: 'Lunch', time: null, foods: [food('2 palms of chicken and a fist of rice', 60, 80, 15)] },
    { name: 'Dinner', time: null, foods: [food('Beef stir fry', 60, 90, 25)] },
  ];
  it('add up and come back as they were written', () => {
    expect(sumOf(day)).toEqual({ kcal: 2040, protein: 145, carbs: 230, fat: 60 });
    expect(readFood(writeFood(day[0]!.foods[0]!))).toEqual(day[0]!.foods[0]);
  });
  it('are checked against what a body needs and what somebody eats', () => {
    const targets = { kcal: 2050, stay: 2500, protein: [130, 180] as [number, number], goal: 'cut' as const, careful: null };
    expect(checkMeals(day, targets, null)).toEqual([]);
    expect(checkMeals(day, { ...targets, kcal: 2500 }, null).join()).toContain('Add about 460');
    expect(checkMeals(day, targets, 'allergic to eggs').join()).toContain('do not eat');
    expect(checkMeals([{ ...day[0]!, foods: [{ ...day[0]!.foods[0]!, kcal: 100 }] }, day[1]!, day[2]!], targets, null).join()).toContain('make 520');
  });
  it.each([
    ['Oat milk', 'lactose', false], ['Glass of milk', 'lactose', true], ['Greek yogurt', 'no dairy', true], ['Peanut butter toast', 'nut allergy', true], ['Peanut butter', 'dairy', false], ['Turkey bacon', 'halal', false], ['2 strips of bacon', 'halal', true],
    ['Gluten-free bread', 'celiac', false], ['Tofu scramble', 'vegan', false], ['Chicken wrap', 'vegetarian', true], ['Grilled mushrooms', 'I hate mushrooms', true], ['Veggie burger', 'vegetarian', false],
  ])('%s for "%s": %s', (what, avoid, is) => {
    expect(forbidden(what, avoid)).toBe(is);
  });
});
