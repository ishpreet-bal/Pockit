import { SymbolView } from 'expo-symbols';

/**
 * SF Symbols on iPhone; the nearest Material Symbol on web and Android.
 *
 * On iOS these are Apple's own icons, which is a large part of what makes an app
 * feel native. The web names exist only so the design-review screenshots — taken
 * from a browser at iPhone size — show the same shapes.
 */
const WEB: Record<string, string> = {
  'dollarsign.circle': 'paid',
  'paintbrush': 'palette',
  'textformat.size': 'format_size',
  'bell': 'notifications',
  'lock': 'lock',
  'house.fill': 'home',
  'arrow.left.arrow.right': 'swap_horiz',
  'target': 'track_changes',
  'chart.line.uptrend.xyaxis': 'trending_up',
  'ellipsis': 'more_horiz',
  'iphone': 'smartphone',
  'music.note': 'music_note',
  'plus': 'add',
  'chevron.right': 'chevron_right',
  'chevron.left': 'chevron_left',
  'arrow.up': 'arrow_upward',
  'star': 'star',
  'square.and.pencil': 'edit_square',
  'repeat': 'repeat',
  'calendar': 'calendar_month',
  'building.columns': 'account_balance',
  'chart.bar': 'bar_chart',
  'square.and.arrow.down': 'download',
  'briefcase': 'work',
  'gearshape': 'settings',
  'magnifyingglass': 'search',
  'cart': 'shopping_cart',
  'fork.knife': 'restaurant',
  'car': 'directions_car',
  'cup.and.saucer': 'local_cafe',
  'lifepreserver': 'health_and_safety',
  'airplane': 'flight',
  'laptopcomputer': 'laptop_mac',
  'bubble.left': 'chat_bubble',
  'location': 'near_me',
  'house': 'home',
  'creditcard': 'credit_card',
  'person.crop.circle': 'account_circle',
  'list.bullet': 'list',
  'doc.text': 'description',
  'calendar.badge.clock': 'event_upcoming',
  'sparkles': 'auto_awesome',
  'book': 'menu_book',
  'xmark': 'close',
  'map': 'map',
  'checkmark': 'check',
  'person.2': 'group',
  'arrow.uturn.left': 'undo',
  'arrow.turn.down.right': 'subdirectory_arrow_right',
  'trash': 'delete',
  'fuelpump': 'local_gas_station',
  'parkingsign': 'local_parking',
  'bus': 'directions_bus',
  'bolt': 'bolt',
  'wifi': 'wifi',
  'play.rectangle': 'subscriptions',
  'film': 'movie',
  'tshirt': 'checkroom',
  'bag': 'shopping_bag',
  'dumbbell': 'fitness_center',
  'heart': 'favorite',
  'graduationcap': 'school',
  'gift': 'redeem',
  'dollarsign': 'payments',
  'scissors': 'content_cut',
  'pawprint': 'pets',
  'chart.pie': 'donut_large',
  'eye': 'visibility',
};

export function Icon({ name, size = 20, color }: { name: string; size?: number; color: string }) {
  return (
    <SymbolView
      name={{ ios: name, android: (WEB[name] ?? 'circle') as never, web: (WEB[name] ?? 'circle') as never } as never}
      size={size}
      tintColor={color}
    />
  );
}
