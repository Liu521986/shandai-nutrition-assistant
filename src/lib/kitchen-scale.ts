// Bluetooth SIG Weight Scale service 0x181D / measurement 0x2A9D.
// Proprietary kitchen scales require a model-specific adapter.
export type WeightCharacteristic = EventTarget & {
  value?: DataView;
  startNotifications(): Promise<WeightCharacteristic>;
  stopNotifications(): Promise<WeightCharacteristic>;
};
export type ScaleDevice = EventTarget & {
  name?: string;
  gatt?: {
    disconnect(): void;
    connect(): Promise<{ getPrimaryService(id: number): Promise<{ getCharacteristic(id: number): Promise<WeightCharacteristic> }> }>;
  };
};
export type BluetoothApi = { requestDevice(options: { filters: Array<{ services: number[] }> }): Promise<ScaleDevice> };

function decodeSfloat(raw: number) {
  let mantissa = raw & 0x0fff;
  if (mantissa >= 0x0800) mantissa -= 0x1000;
  let exponent = raw >> 12;
  if (exponent >= 0x0008) exponent -= 0x0010;
  return mantissa * Math.pow(10, exponent);
}

export function decodeWeightGrams(value: DataView): number | null {
  if (value.byteLength < 3) return null;
  const raw = value.getUint16(1, true);
  if (raw === 0x07ff) return null;
  const kilograms = decodeSfloat(raw);
  const grams = (value.getUint8(0) & 1) ? kilograms * 453.59237 : kilograms * 1000;
  return Number.isFinite(grams) && grams >= 0 ? Number(grams.toFixed(2)) : null;
}

export type WeightSample = { grams: number; time: number };
// Conservative stable-reading detector. Reject stale, noisy and disconnected data.
export function stableWeight(samples: WeightSample[]): number | null {
  const window = samples.slice(-4);
  if (window.length < 4 || window.some(s => !Number.isFinite(s.grams) || s.grams < 0)) return null;
  const duration = window[3].time - window[0].time;
  if (duration < 700 || duration > 10000) return null;
  if (window.slice(1).some((s, i) => s.time <= window[i].time)) return null;
  const values = window.map(s => s.grams);
  if (Math.max(...values) - Math.min(...values) > 1) return null;
  return Number((values.reduce((sum, n) => sum + n, 0) / 4).toFixed(1));
}
