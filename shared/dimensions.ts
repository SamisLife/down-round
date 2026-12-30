// Metres in the bike's local frame, measured forward from the rider origin.
export const REAR_AXLE = -0.5,
  FRONT_AXLE = 0.66,
  WHEEL_RADIUS = 0.345;

export const CAR_L = 4.3,
  CAR_W = 1.8,
  CANDLE_HALF_WIDTH = 0.5;

// hs and hd are half extents along and across the street. The riding
// collision envelope differs from the solid surface used for tumbling.
export const CAR = { hs: CAR_L / 2, hd: CAR_W / 2, h: 0 } as const;
export const CAR_BODY = {
  hs: 2.2,
  hd: CAR.hd,
  h: 1.4,
  roofHalfLength: 0.84,
  glassLength: 0.84,
  deckDrop: 0.56,
} as const;
export const CART = { hs: 0.62, hd: 0.4, h: 0.85 } as const;
export const SCOOTER = { hs: 0.95, hd: 0.42, h: 1.08 } as const;
export const SCOOTER_BODY = { ...SCOOTER, hd: 0.4 } as const;
export const BULL = { hs: 1.15, hd: 0.45, h: 1.12 } as const;
export const BEAR = { hs: 0.65, hd: 0.6, h: 1.12 } as const;
export const PEN_BEAR = { hs: 0.45, hd: 0.5, h: BEAR.h } as const;
