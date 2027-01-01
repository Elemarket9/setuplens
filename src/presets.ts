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

export interface RepairPreset {
  id: string;
  category: string;
  title: string;
  description: string;
  deviceName: string;
  errorCode: string;
  symptom: string;
}

export const COMPARE_PRESETS: ComparePreset[] = [
  {
    id: "cmp-inverters",
    category: "Solar & Backup Power",
    title: "Growatt 5kW vs Deye 5kW vs Felicity 5kW",
    description: "MPPT efficiency, lithium BMS support, AC surge handling, 3-year cost & local parts.",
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
    id: "cmp-fridges",
    category: "Refrigerators",
    title: "LG Linear Inverter vs Samsung Digital vs Nasco",
    description: "Power-outage hold time, compressor durability, voltage guard, and repairability.",
    promptText: "LG Smart Inverter 312L Double-Door Fridge vs Samsung Digital Inverter 300L Fridge vs Nasco 300L Double-Door Fridge",
    defaultNeeds: "230V/50Hz frequent power cuts, 8-hour cold retention, low power draw on solar inverter, affordable spare parts",
  },
  {
    id: "cmp-phones",
    category: "Smartphones",
    title: "Samsung Galaxy S25 vs iPhone 16 vs Google Pixel 9",
    description: "Battery life, camera quality, dual-SIM / eSIM, screen repair cost, and resale value.",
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
  {
    id: "cmp-laptops",
    category: "Laptops",
    title: "MacBook Air M3 vs ThinkPad T14 vs Dell XPS 13",
    description: "Battery during outages, upgradeability/repairability, ports, and thermal durability.",
    promptText: "Apple MacBook Air 13 M3 vs Lenovo ThinkPad T14 Gen 4 vs Dell XPS 13",
    defaultNeeds: "Software work + video calls, 10+ hour battery for power cuts, durable keyboard, easy local repair",
  },
];

export const REPAIR_PRESETS: RepairPreset[] = [
  {
    id: "rep-washer-oe",
    category: "Washing Machine",
    title: "Front-Load Washer — OE / Won't Drain",
    description: "Standing water in drum, OE error code, humming pump noise during spin cycle.",
    deviceName: "LG Direct Drive 8kg Front-Load Washing Machine",
    errorCode: "OE",
    symptom: "Washer stops mid-cycle with water still inside the drum and flashes OE error. I can hear a faint hum from the bottom.",
  },
  {
    id: "rep-inverter-f09",
    category: "Solar & Power",
    title: "5kW Solar Inverter — Fault 09 / Overload Trip",
    description: "Inverter trips with red fault LED when heavy load or grid returns.",
    deviceName: "Growatt SPF 5000 ES 5kW Hybrid Inverter",
    errorCode: "Fault 09 / Bus Soft Start Failed",
    symptom: "Inverter clicks off when powering up with battery connected and displays Fault 09 with red fault indicator.",
  },
  {
    id: "rep-ac-warm",
    category: "Air Conditioner",
    title: "Split AC — Blowing Warm Air / E1 Error",
    description: "Indoor fan runs normally, outdoor unit compressor does not kick on or trips.",
    deviceName: "Midea 1.5HP Inverter Split Air Conditioner",
    errorCode: "E1",
    symptom: "Indoor unit turns on and blows room-temperature air, outdoor fan spins briefly then stops, display shows E1.",
  },
  {
    id: "rep-gen-stall",
    category: "Generator",
    title: "Petrol Generator — Starts Then Stalls",
    description: "Engine fires up with choke on, sputters and dies after 10–15 seconds.",
    deviceName: "3.5kVA Portable Petrol Generator",
    errorCode: "No digital code (Low-oil LED flickers)",
    symptom: "Generator starts on first pull with choke closed, runs roughly for 10 seconds when choke is opened, then dies.",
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
