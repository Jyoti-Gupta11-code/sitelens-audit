export interface ColorPalette {
  enabled: boolean;
  reset: (text: string) => string;
  bold: (text: string) => string;
  dim: (text: string) => string;
  red: (text: string) => string;
  green: (text: string) => string;
  yellow: (text: string) => string;
  blue: (text: string) => string;
  cyan: (text: string) => string;
  magenta: (text: string) => string;
  gray: (text: string) => string;
  bgGreen: (text: string) => string;
  bgYellow: (text: string) => string;
  bgRed: (text: string) => string;
}

function wrap(code: string, enabled: boolean): (text: string) => string {
  if (!enabled) {
    return (text: string) => text;
  }
  return (text: string) => `\u001b[${code}m${text}\u001b[0m`;
}

export function shouldUseColor(explicitNoColor = false): boolean {
  if (explicitNoColor) {
    return false;
  }
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') {
    return false;
  }
  if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== '0') {
    return true;
  }
  return Boolean(process.stdout.isTTY);
}

export function createPalette(enabled: boolean): ColorPalette {
  return {
    enabled,
    reset: wrap('0', enabled),
    bold: wrap('1', enabled),
    dim: wrap('2', enabled),
    red: wrap('31', enabled),
    green: wrap('32', enabled),
    yellow: wrap('33', enabled),
    blue: wrap('34', enabled),
    magenta: wrap('35', enabled),
    cyan: wrap('36', enabled),
    gray: wrap('90', enabled),
    bgGreen: wrap('42;30', enabled),
    bgYellow: wrap('43;30', enabled),
    bgRed: wrap('41;37', enabled),
  };
}
