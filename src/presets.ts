export interface DevicePreset {
  id: string;
  category: string;
  name: string;
  description: string;
  promptText: string;
}

export interface ComparePreset {
  id: string;
  category: string;
  title: string;
  description: string;
  promptText: string;
  defaultNeeds: string;
}

export const COMPARE_PRESETS: ComparePreset[] = [
  {
    id: "cmp-inverters",
    category: "Solar & Backup Power",
    title: "Growatt 5kW vs Deye 5kW vs Felicity 5kW",
    description: "Compare hybrid solar inverters on MPPT efficiency, lithium BMS support, surge handling & warranty.",
    promptText: "Growatt SPF 5000 ES vs Deye SUN-5K-SG03LP1 vs Felicity IVEM5048 5kW Hybrid Solar Inverter",
    defaultNeeds: "230V/50Hz grid with frequent outages, lithium 48V battery, home fridge + AC + TVs, easy technician servicing",
  },
  {
    id: "cmp-ac",
    category: "Air Conditioners",
    title: "LG Dual Inverter 1.5HP vs Midea Xtreme vs Hisense",
    description: "Energy bills, voltage fluctuation protection, cooling speed, and local spare parts.",
    promptText: "LG Dual Inverter 1.5HP Split AC vs Midea Xtreme Save 1.5HP Inverter AC vs Hisense 1.5HP Inverter Split AC",
    defaultNeeds: "Hot humid climate, unstable voltage, lowest monthly electricity bill, quiet bedroom cooling",
  },
  {
    id: "cmp-phones",
    category: "Smartphones",
    title: "Samsung Galaxy S25 vs iPhone 16 vs Google Pixel 9",
    description: "Battery life, camera quality, dual-SIM / eSIM, repair cost, and resale value.",
    promptText: "Samsung Galaxy S25 vs Apple iPhone 16 vs Google Pixel 9",
    defaultNeeds: "All-day battery, great low-light photos, reliable network bands, strong durability and resale value",
  },
  {
    id: "cmp-washers",
    category: "Home Appliances",
    title: "LG Front-Load 8kg vs Samsung EcoBubble vs Hisense",
    description: "Water & power efficiency, motor reliability, detergent cost, and ease of installation.",
    promptText: "LG Direct Drive 8kg Front-Load Washer vs Samsung EcoBubble 8kg Front-Load vs Hisense 8kg Inverter Front-Load",
    defaultNeeds: "Family of 4, low water pressure tolerance, quiet spin, easy plumbing setup, durable motor",
  },
];

export const DEVICE_PRESETS: DevicePreset[] = [
  {
    id: "solar-inverter-5kva",
    category: "Solar & Power",
    name: "5kVA Hybrid Solar Inverter",
    description: "Safe battery breaker sequence, DC polarity check, AC input/output terminals, and PV startup.",
    promptText:
      "5kVA 48V Hybrid Solar Inverter (MPPT) wall-mount and safe terminal wiring checklist: battery DC breaker OFF check, positive/negative 48V battery bank connection, AC IN grid breaker, AC OUT load distribution, solar PV array input, and LCD startup sequence.",
  },
  {
    id: "front-load-washer",
    category: "Home Appliance",
    name: "Front-Load Washing Machine",
    description: "Transit bolt removal, leveling feet, cold-water inlet hose, drain height, and calibration wash.",
    promptText:
      "8kg Front-Load Inverter Washing Machine first-time installation: remove all 4 rear transit bolts and install plastic caps, level all four feet with spirit level, connect cold water inlet hose hand-tight, hook drain hose at 60-90cm height, plug into grounded outlet, and run drum calibration.",
  },
  {
    id: "espresso-machine",
    category: "Kitchen Appliance",
    name: "Espresso Coffee Machine",
    description: "Water filter priming, tank seating, bean hopper lock, and first flush cycle.",
    promptText:
      "Semi-automatic Espresso Coffee Machine with built-in burr grinder first-time unboxing: remove transit tape, soak and install charcoal water filter in rear reservoir, lock bean hopper clockwise, attach 54mm portafilter, power on and run first hot-water flush cycle.",
  },
  {
    id: "router-ax55",
    category: "Networking",
    name: "Dual-Band Wi-Fi 6 Router (AX3000)",
    description: "WAN/LAN port cabling, power-up LED check, and first-time SSID configuration.",
    promptText:
      "TP-Link Archer AX55 AX3000 Dual-Band Gigabit Wi-Fi 6 Router first-time hardware unboxing, antenna orientation, modem-to-blue-WAN Ethernet cabling, power adapter connection, LED verification, and admin setup.",
  },
];
