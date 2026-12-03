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
import { buildRecipe } from './recipe.js';
import { buildHtmlScene } from './htmlScene.js';

registerBuilder('garden', buildGarden);
registerBuilder('underwater', buildUnderwater);
registerBuilder('space', buildSpace);
registerBuilder('forest', buildForest);
// v1.2: generic data-driven builder — new worlds need only a world.json (docs/PROCEDURAL_WORLD_GUIDE.md).
registerBuilder('recipe', buildRecipe);
// v1.2: a stand-alone three.js HTML page used as a world (docs/PROCEDURAL_WORLD_GUIDE.md §9).
registerBuilder('html-scene', buildHtmlScene);
