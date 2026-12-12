/** 把 RGB 三个通道写成小写十六进制颜色。 */
export function toHexColor(red: number, green: number, blue: number): string {
  return `#${red.toString(16).padStart(2, "0")}${green
    .toString(16)
    .padStart(2, "0")}${blue.toString(16).padStart(2, "0")}`;
}
