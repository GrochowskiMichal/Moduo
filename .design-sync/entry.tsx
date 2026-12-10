// AUTO-GENERATED barrel for the Moduo design-system bundle (explicit named re-exports).
// export * is invisible to esbuild metafile, so each module is enumerated explicitly.

export { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/avatar";
export { Badge, badgeVariants } from "@/components/ui/badge";
export { Button, buttonVariants } from "@/components/ui/button";
export { Calendar } from "@/components/ui/calendar";
export { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
export { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut, useCommandPaletteShortcut } from "@/components/ui/command";
export { CompleteToggle } from "@/components/ui/complete-toggle";
export { ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuPortal, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from "@/components/ui/context-menu";
export { DateField } from "@/components/ui/date-field";
export { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
export { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
export { EmptyState } from "@/components/ui/empty-state";
export { IconButton } from "@/components/ui/icon-button";
export { Icon } from "@/components/ui/icon";
export { Input } from "@/components/ui/input";
export { Label } from "@/components/ui/label";
export { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
export { PropertyRow } from "@/components/ui/property-row";
export { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
export { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
export { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
export { SegmentedControl } from "@/components/ui/segmented-control";
export { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
export { Separator } from "@/components/ui/separator";
export { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
export { Toaster } from "@/components/ui/sonner";
export { Switch } from "@/components/ui/switch";
export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants } from "@/components/ui/tabs";
export { TagInput } from "@/components/ui/tag-input";
export { Textarea } from "@/components/ui/textarea";
export { Toolbar } from "@/components/ui/toolbar";
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
export { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay, AlertDialogPortal, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
export { Checkbox } from "@/components/ui/checkbox";
export { Chip, ChipButton, chipClasses, PickerPill } from "@/components/ui/chip";
export { CODE_LENGTH, CodeInput, extractCode } from "@/components/ui/code-input";
export { CollectionHeader } from "@/components/ui/collection-header";
export { DetailTitle, detailTitleVariants } from "@/components/ui/detail-title";
export { DisplayMenu, sanitizeDisplayValue } from "@/components/ui/display-menu";
export { DRAG_SOURCE, DragOverlaySurface, DROP_TARGET, InsertionLine, NestPreview, SortedNote } from "@/components/ui/drag-visuals";
export { Eyebrow, eyebrowVariants } from "@/components/ui/eyebrow";
export { FEED_COMPOSER_FILLED, FeedCard, FeedComposer, FeedComposerInput, FeedItem } from "@/components/ui/feed";
export { FilterBar, FilterButton, FilterChip, FilterMenu } from "@/components/ui/filter-bar";
export { GroupHeader } from "@/components/ui/group-header";
export { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
export { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";
export { ItemCard, ItemCardMeta, ItemCardTitle } from "@/components/ui/item-card";
export { Kbd } from "@/components/ui/kbd";
export { MetaCount, MetaCounts } from "@/components/ui/meta-count";
export { focusNavRow, NavRow, NavRowDot, NavRowField, NavRowInput, NavSectionHeader, restoreNavFocus } from "@/components/ui/nav-row";
export { Progress } from "@/components/ui/progress";
export { QuickReactionRow, ReactionButton, Reactions } from "@/components/ui/reactions";
export { Row, RowColumn, RowColumns, RowLead, RowMeta, RowTitle } from "@/components/ui/row";
export { Skeleton } from "@/components/ui/skeleton";
export { Slider } from "@/components/ui/slider";
export { WaitOrb } from "@/components/ui/wait-orb";
export { NotificationCenter } from "@/components/notification-center";
export { TagChip, TagChipList } from "@/components/tag-chip";
export { TagPicker } from "@/components/tag-picker";
export { WorkspaceSwitcher } from "@/components/workspace-switcher";

// App contexts exposed on window.ModuoDS so the preview decorator chain wraps
// stories in the SAME context instances the components consume (otherwise
// useWorkspace/useAuth/Tooltip throw "must be used within Provider"). The
// decorator imports these from "moduo" (-> window.ModuoDS via the converter's
// dsShim; -> this barrel via a vite alias in the reference build).
export { AuthContext } from "@/providers/auth-provider";
export { WorkspaceContext } from "@/features/workspaces/workspace-context";
