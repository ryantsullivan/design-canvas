import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuTrigger,
} from '@kit';

export default function Example() {
  return (
    <NavigationMenu defaultValue="product" style={{ minHeight: 170 }}>
      <NavigationMenuItem value="product">
        <NavigationMenuTrigger>Product</NavigationMenuTrigger>
        <NavigationMenuContent>
          <NavigationMenuLink href="#">Requests</NavigationMenuLink>
          <NavigationMenuLink href="#">Budgets</NavigationMenuLink>
          <NavigationMenuLink href="#">Reports</NavigationMenuLink>
        </NavigationMenuContent>
      </NavigationMenuItem>
      <NavigationMenuItem>
        <NavigationMenuLink href="#">Pricing</NavigationMenuLink>
      </NavigationMenuItem>
    </NavigationMenu>
  );
}
