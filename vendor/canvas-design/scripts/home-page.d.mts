export const OUT: string;
export function homePage(): Promise<Map<string, Uint8Array>>;
export function outOfDate(files: Map<string, Uint8Array>): Promise<string[]>;
