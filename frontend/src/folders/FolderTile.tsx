import {
  Activity, Anchor, Apple, Archive, Baby, Bed, Beer, Bell, Bike, Bird, Book, BookOpen, Bookmark, Brain, BriefcaseBusiness, Bug,
  Building2, Bus, Cake, Calendar, Camera, Car, Carrot, Cat, ChefHat, ClipboardList, Clock, Cloud, Code, Coffee, Compass,
  CreditCard, Croissant, Crown, Dice5, Dog, Dumbbell, FileText, Film, Fish, Flag, Flame, Flower2, Folder, Footprints, Fuel,
  Gamepad2, Gem, Gift, Globe, GraduationCap, Guitar, Hammer, Headphones, Heart, HeartPulse, Hotel, Hourglass, House,
  IceCreamCone, Inbox, Key, Lamp, Landmark, Languages, Laptop, Leaf, Library, Lightbulb, ListChecks, Mail, Map, MapPin, Medal,
  MessageCircle, Mic, Moon, Mountain, Music, Newspaper, Notebook, NotebookPen, Paintbrush, Palette, Paperclip, PartyPopper,
  PawPrint, PenLine, Phone, PiggyBank, Pill, Pizza, Plane, Popcorn, Puzzle, Receipt, Rocket, Sailboat, Salad, Sandwich,
  Scissors, Shield, Shirt, Ship, ShoppingBag, ShoppingCart, Smartphone, Smile, Snowflake, Sofa, Soup, Sparkles, Star,
  Stethoscope, Store, Sun, Tag, Target, Tent, Ticket, Train, TreePine, TrendingUp, Trophy, Tv, Umbrella, User, Users,
  Utensils, Wallet, Waves, Wine, Wrench, Zap,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'

/** The icons a folder can have, in picker order (the keys are stored, so they never change). */
export const FOLDER_ICONS: Record<string, LucideIcon> = {
  folder: Folder, person: User, work: BriefcaseBusiness, bag: ShoppingBag, bulb: Lightbulb, plane: Plane,
  home: House, heart: Heart, book: BookOpen, star: Star, money: Wallet, music: Music,
  // notes and things to do
  archive: Archive, inbox: Inbox, bookmark: Bookmark, tag: Tag, clip: Paperclip, file: FileText,
  clipboard: ClipboardList, checks: ListChecks, notebook: NotebookPen, pen: PenLine, calendar: Calendar, clock: Clock,
  hourglass: Hourglass, bell: Bell, target: Target, brain: Brain, rocket: Rocket, zap: Zap,
  // people and life
  people: Users, smile: Smile, baby: Baby, school: GraduationCap, languages: Languages, chat: MessageCircle,
  mail: Mail, phone: Phone, gift: Gift, party: PartyPopper, crown: Crown, gem: Gem,
  // money and shopping
  cart: ShoppingCart, store: Store, card: CreditCard, savings: PiggyBank, bank: Landmark, trend: TrendingUp,
  receipt: Receipt, building: Building2, key: Key, shield: Shield,
  // home
  bed: Bed, sofa: Sofa, lamp: Lamp, tools: Wrench, hammer: Hammer, brush: Paintbrush, scissors: Scissors, shirt: Shirt,
  // food
  food: Utensils, chef: ChefHat, coffee: Coffee, pizza: Pizza, salad: Salad, soup: Soup, sandwich: Sandwich,
  croissant: Croissant, carrot: Carrot, apple: Apple, cake: Cake, icecream: IceCreamCone, wine: Wine, beer: Beer, popcorn: Popcorn,
  // health and sport
  health: HeartPulse, pill: Pill, doctor: Stethoscope, activity: Activity, gym: Dumbbell, steps: Footprints,
  bike: Bike, trophy: Trophy, medal: Medal,
  // travel and places
  car: Car, fuel: Fuel, bus: Bus, train: Train, ship: Ship, sail: Sailboat, place: MapPin, map: Map, globe: Globe,
  compass: Compass, hotel: Hotel, ticket: Ticket, tent: Tent, mountain: Mountain, anchor: Anchor, waves: Waves,
  // nature
  plant: Leaf, tree: TreePine, flower: Flower2, sun: Sun, moon: Moon, cloud: Cloud, umbrella: Umbrella, snow: Snowflake,
  flame: Flame, sparkles: Sparkles, pet: PawPrint, dog: Dog, cat: Cat, bird: Bird, fish: Fish, bug: Bug,
  // fun and making
  camera: Camera, film: Film, tv: Tv, headphones: Headphones, mic: Mic, guitar: Guitar, game: Gamepad2, dice: Dice5,
  puzzle: Puzzle, art: Palette, code: Code, laptop: Laptop, mobile: Smartphone, reading: Book, library: Library, news: Newspaper,
  flag: Flag,
}
export const iconOf = (key: string): LucideIcon => key === 'all' ? Notebook : FOLDER_ICONS[key] ?? Folder

/** Dark ink on a light colour, light ink on a dark one (a custom colour can be either). */
export const inkOn = (hex: string, dark = 110) => {
  const n = parseInt(hex.slice(1, 7), 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > dark ? '#0b0b0b' : '#F2F2F2'
}

/** The page's accents in a folder's colour (the home screen, an open note). What sits on them stays dark, except on a very dark custom colour. */
export const accents = (c: string) => ({
  '--primary': c, '--soft': `color-mix(in srgb, ${c} 30%, transparent)`, '--sel': `color-mix(in srgb, ${c} 22%, #181D23)`,
  ...(inkOn(c, 60) === '#F2F2F2' && { '--primary-foreground': '#F2F2F2' }),
}) as React.CSSProperties

/** The folder being shown, in the drawer and Move to: its row filled with its colour, and what's at the row's end. */
export const rowOn = (color?: string | null) => `color-mix(in srgb, ${color ?? '#2BC4C4'} 30%, var(--background))`
export const rowOnText = (color?: string | null) => `color-mix(in srgb, ${color ?? '#2BC4C4'} 30%, #d3dae2)`

/**
 * A folder's rounded-square icon. `tint` (the drawer, Move to): the icon on a wash of the folder's own colour, stronger
 * for the one being shown (`on`). Without it, `on` is filled with the colour.
 */
export function FolderTile({ icon, color, on, tint, className, iconClassName, style: size, iconStyle }: { icon: string; color?: string | null; on?: boolean; tint?: boolean; className?: string; iconClassName?: string
  /** Exact sizes (the PC's tiles follow the text they sit by). */
  style?: React.CSSProperties; iconStyle?: React.CSSProperties }) {
  const Icon = iconOf(icon)
  const c = color ?? '#2BC4C4'
  const style = tint ? { background: `color-mix(in srgb, ${c} ${on ? 48 : 22}%, transparent)`, color: on ? '#fff' : c }
    : on ? (color ? { background: color, color: inkOn(color) } : undefined)
    : color ? { color } : undefined
  return (
    <span
      className={cn('flex size-[34px] shrink-0 items-center justify-center rounded-[11px] transition-[background-color,color] duration-150',
        on && !tint ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-foreground', className)}
      style={{ ...style, ...size }}
    >
      <Icon className={cn('size-[18px]', iconClassName)} style={iconStyle} />
    </span>
  )
}
