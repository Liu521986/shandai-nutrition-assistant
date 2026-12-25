import { numeric } from './recommendation';

type Intake = { carbs_g?: unknown; sodium_mg?: unknown; protein_g?: unknown; calories?: unknown; nutrition_source?: unknown };
export function sumIntake(rows: Intake[], key: 'carbs_g' | 'sodium_mg' | 'protein_g' | 'calories') {
  let known = 0, missing = 0, estimated = 0;
  for (const row of rows) {
    const amount = numeric(row[key]);
    if (amount === null) missing++;
    else { known += amount; if (['estimated', 'reference', 'unknown'].includes(String(row.nutrition_source))) estimated++; }
  }
  return { known, missing, estimated, total: missing ? null : known, complete: missing === 0, exact: missing === 0 && estimated === 0 };
}
