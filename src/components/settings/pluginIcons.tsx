/** The drawing for each plugin icon name (electron/engine/pluginIcons.ts). */
import type { LucideIcon } from 'lucide-react';
import {
  Baby, Bell, BookOpen, Bot, Building2, CalendarDays, Camera, Car, ChartLine, Clapperboard, Code, Dumbbell, Folder, Gamepad2, Globe,
  GraduationCap, Heart, House, Inbox, Laptop, Leaf, Mail, Map, MessageCircle, Music, Newspaper, PawPrint, Phone, Plane, Puzzle, Search,
  Mic, ShoppingCart, Sparkles, Star, Sun, Trophy, Users, UtensilsCrossed, Wallet, Zap,
} from 'lucide-react';
import type { PluginIconName } from '../../../electron/engine/pluginIcons';

export const PLUGIN_ICON_DRAWINGS: Record<PluginIconName, LucideIcon> = {
  puzzle: Puzzle, inbox: Inbox, message: MessageCircle, folder: Folder, laptop: Laptop, calendar: CalendarDays, users: Users, home: House,
  building: Building2, bot: Bot, newspaper: Newspaper, book: BookOpen, search: Search, globe: Globe, music: Music, video: Clapperboard,
  camera: Camera, heart: Heart, dumbbell: Dumbbell, utensils: UtensilsCrossed, shopping: ShoppingCart, wallet: Wallet, chart: ChartLine,
  plane: Plane, car: Car, leaf: Leaf, sun: Sun, graduation: GraduationCap, code: Code, gamepad: Gamepad2, trophy: Trophy, star: Star,
  bell: Bell, mail: Mail, phone: Phone, map: Map, sparkles: Sparkles, zap: Zap, paw: PawPrint, baby: Baby, mic: Mic,
};

export const pluginIconDrawing = (name: string | undefined): LucideIcon => PLUGIN_ICON_DRAWINGS[name as PluginIconName] || Puzzle;
