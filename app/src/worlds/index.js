/**
 * Doodle World — world builder registry.
 * The four sample worlds are procedural builders (zero external assets →
 * guaranteed offline). Custom GLB worlds need no code: they are packages with
 * environment.type = "glb" (see docs/WORLD_CREATION_GUIDE.md).
 */

import { registerBuilder } from '../world/worldEngine.js';
import { buildGarden } from './garden.js';
import { buildUnderwater } from './underwater.js';
import { buildSpace } from './space.js';
import { buildForest } from './forest.js';

registerBuilder('garden', buildGarden);
registerBuilder('underwater', buildUnderwater);
registerBuilder('space', buildSpace);
registerBuilder('forest', buildForest);
