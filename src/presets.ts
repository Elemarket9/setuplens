export interface DevicePreset {
  id: string;
  category: string;
  name: string;
  description: string;
  promptText: string;
}

export const DEVICE_PRESETS: DevicePreset[] = [
  {
    id: "router-ax55",
    category: "Networking",
    name: "Dual-Band Wi-Fi 6 Router (AX3000)",
    description: "WAN/LAN port cabling, power-up LED check, and first-time SSID configuration.",
    promptText:
      "TP-Link Archer AX55 AX3000 Dual-Band Gigabit Wi-Fi 6 Router first-time hardware unboxing, antenna orientation, modem-to-blue-WAN Ethernet cabling, power adapter connection, LED verification, and admin setup.",
  },
  {
    id: "solar-inverter-5kva",
    category: "Solar & Power",
    name: "5kVA Hybrid Solar Inverter",
    description: "Safe battery breaker sequence, DC polarity check, AC input/output terminals, and PV startup.",
    promptText:
      "5kVA 48V Hybrid Solar Inverter (MPPT) wall-mount and safe terminal wiring checklist: battery DC breaker OFF check, positive/negative 48V battery bank connection, AC IN grid breaker, AC OUT load distribution, solar PV array input, and LCD startup sequence.",
  },
  {
    id: "espresso-machine",
    category: "Kitchen Appliance",
    name: "Espresso Coffee Machine",
    description: "Water filter priming, tank seating, bean hopper lock, and first flush cycle.",
    promptText:
      "Semi-automatic Espresso Coffee Machine with built-in burr grinder first-time unboxing: remove transit tape, soak and install charcoal water filter in rear reservoir, lock bean hopper clockwise, attach 54mm portafilter, power on and run first hot-water flush cycle.",
  },
];
