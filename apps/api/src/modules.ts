import type { ForgePlatform } from "@funkonext/core";
import {
  registerBrickBuilderModule,
  registerCabinetModule,
  registerDinSignsModule,
  registerGadgets3dModule,
  registerHingeBoxModule,
  registerKeychainTagsModule,
  registerLabelsModule,
  registerOrganizerModule,
  registerStampCraftModule,
  registerSwapTagsModule,
  registerTabletopGamesModule,
} from "@funkonext/module-labels";
import { registerSparePartsModule } from "@funkonext/module-spare-parts";

/** The generators this installation offers, for the server and for its compute threads alike. */
export function registerModules(platform: ForgePlatform): void {
  registerLabelsModule(platform);
  registerSparePartsModule(platform);
  registerSwapTagsModule(platform);
  registerStampCraftModule(platform);
  registerHingeBoxModule(platform);
  registerBrickBuilderModule(platform);
  registerGadgets3dModule(platform);
  registerTabletopGamesModule(platform);
  registerKeychainTagsModule(platform);
  registerDinSignsModule(platform);
  registerOrganizerModule(platform);
  registerCabinetModule(platform);
}
