import type { ExamplePreset } from '../types/harofree';

/**
 * Six editable example presets.
 * Note: The five-page bakery example ("restaurant") is intentionally kept separate
 * from the contradictory three-page example ("conflict").
 */
export const EXAMPLE_PRESETS: ExamplePreset[] = [
  {
    id: 'restaurant',
    label: 'Restaurant website',
    description: 'Clean 5-page bakery request with budget, photos, and vague terms.',
    text: 'We need a modern five-page bakery website with Home, Menu, About, Gallery and Contact pages. Include a contact form. We will provide photos. Our maximum budget is ₹30,000. Please launch ASAP.',
  },
  {
    id: 'ecommerce',
    label: 'E-commerce website',
    description: 'Online skincare store with catalog, cart, and Razorpay checkout.',
    text: "We want to launch an online store for our handmade skincare brand with product categories, cart, Razorpay checkout, and an About page. We have 25 products ready. Budget is ₹65,000 and we'd like to launch in 4 weeks.",
  },
  {
    id: 'mobile',
    label: 'Mobile application',
    description: 'iOS and Android dental booking app with payment excluded in v1.',
    text: 'Looking for an iOS and Android booking app for our dental clinic. Patients should view slots and get reminders. No payment needed in v1. Please share timeline.',
  },
  {
    id: 'graphic',
    label: 'Graphic design',
    description: 'Brand refresh with logo, business card, and Instagram templates.',
    text: 'We need a brand refresh including a primary logo, business card, and Instagram templates. Keep our existing forest green color. Need source files by Friday.',
  },
  {
    id: 'vague',
    label: 'Vague project request',
    description: 'Minimal request with subjective goals and missing scope.',
    text: 'Build a website for my consulting business. Make it look premium and fast.',
  },
  {
    id: 'conflict',
    label: 'Conflicting requirements',
    description: 'Three-page claim versus five named pages, plus blog contradiction.',
    text: 'I need a three-page website with Home, About, Services, Gallery and Contact. Do not include a blog, but make sure we can publish weekly articles on the site.',
  },
];

export const DEFAULT_EXAMPLE_TEXT = EXAMPLE_PRESETS[0].text;
