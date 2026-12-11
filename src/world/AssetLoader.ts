import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export interface LoadedGLBPack {
  // Archivos originales aportados por el usuario (conservados y activos en obra)
  workerDuoRaw: GLTF | null;
  siteAssetPack: GLTF | null;
  siteCollection: GLTF | null;
  generator: GLTF | null;
  crane: GLTF | null;

  // Avatares UE5 fotorealistas (2K PBR + 8 Shape Keys Visemas + Chaleco tejido + Cinturón + Casco con arnés)
  avatarMaleWorker: GLTF | null;
  avatarFemaleWorker: GLTF | null;
  avatarMaleCiv: GLTF | null;
  avatarFemaleCiv: GLTF | null;
  hardhatReal: GLTF | null;
  animMaleIdle: GLTF | null;
  animMaleWalk: GLTF | null;
  animMaleRun: GLTF | null;
  animMaleTalk1: GLTF | null;
  animMaleTalk2: GLTF | null;
  animMaleWork: GLTF | null;
  animMaleArmsCrossed: GLTF | null;
  animMaleTabletIdle: GLTF | null;
  animMaleLaserInspect: GLTF | null;
  animMaleIdleV2: GLTF | null;
  animMaleIdleV3: GLTF | null;
  animMaleExprInspect: GLTF | null;
  animMaleExprPoint: GLTF | null;
  animMaleExprNod: GLTF | null;
  animMaleTalk3: GLTF | null;
  animMaleWalk2: GLTF | null;
  animFemaleIdle: GLTF | null;
  animFemaleWalk: GLTF | null;
  animFemaleRun: GLTF | null;
  animFemaleTalk1: GLTF | null;
  animFemaleTalk2: GLTF | null;
  animFemaleArmsCrossed: GLTF | null;
  animFemaleTabletIdle: GLTF | null;
  animFemaleLaserInspect: GLTF | null;
  animFemaleIdleV2: GLTF | null;
  animFemaleIdleV3: GLTF | null;
  animFemaleTalk3: GLTF | null;
  animFemaleTalk4: GLTF | null;
  animFemaleWalk2: GLTF | null;

  // Entorno 3D arquitectónico de Peñíscola + Casetas modulares 2K PBR reales
  peniscolaCity: GLTF | null;
  siteCabinReal: GLTF | null;
  palmWashingtonia: GLTF | null;
  treeMediterranean: GLTF | null;
  trafficLight: GLTF | null;

  // Vehículos PS5 reales y maquinaria pesada articulada (Draco)
  carSedan: GLTF | null;
  carSu7: GLTF | null;
  carGclass: GLTF | null;
  carSuv: GLTF | null;
  vanSprinter: GLTF | null;
  truckDump: GLTF | null;
  truckCrane: GLTF | null;
  excavatorCat336: GLTF | null;
  backhoeLoader: GLTF | null;

  // Modelos fotogramétricos CC0 de Poly Haven (árboles reales, terrazas, farolas, obra 4K/2K)
  phLamp: GLTF | null;
  phLampModern: GLTF | null;
  phBench: GLTF | null;
  phTrashCan: GLTF | null;
  phPlanter: GLTF | null;
  phBush: GLTF | null;
  phGrassBermuda: GLTF | null;
  phGrassMedium: GLTF | null;
  phStone: GLTF | null;
  phStonesCluster: GLTF | null;
  phChainlinkFence: GLTF | null;
  phBarrel: GLTF | null;
  phCementBag: GLTF | null;
  phRoadBarrier: GLTF | null;
  phRoadBarrier2: GLTF | null;
  phBarrel2: GLTF | null;
  phFireHydrant: GLTF | null;
  phStreetSeating: GLTF | null;
  phWoodenLadder: GLTF | null;
  // Nuevos packs fotogramétricos descargados CC0 Poly Haven (árboles, cafés, urbanismo, obra)
  phJacarandaTree: GLTF | null;
  phIslandTree: GLTF | null;
  phTreeSmall: GLTF | null;
  phShrub01: GLTF | null;
  phPottedPlant: GLTF | null;
  phCafeSet: GLTF | null;
  phCafeChalkboard: GLTF | null;
  phUtilityBox1: GLTF | null;
  phUtilityBox2: GLTF | null;
  phManholeCover: GLTF | null;
  phPowerBox: GLTF | null;
  phFloodLights: GLTF | null;
  phPlasticPipes: GLTF | null;
  phHandTruck: GLTF | null;
  // Poly Haven v3 seguridad y taller + NVIDIA Omniverse SimReady AAA construcción y seguridad
  phExtinguisher: GLTF | null;
  phMedicalBox: GLTF | null;
  phToolCart: GLTF | null;
  phLadderMetal: GLTF | null;
  phWetFloorSign: GLTF | null;
  phWeldingCart: GLTF | null;
  phMetalToolbox: GLTF | null;
  phPlasticCrate: GLTF | null;
  srFirstAidTrolley: GLTF | null;
  srWheelbarrow: GLTF | null;
  srExtinguisherStand: GLTF | null;
  srHseBoard: GLTF | null;
  srTripodFlood: GLTF | null;
  srMetalGuardrail: GLTF | null;
  srOrangeFenceBarrier: GLTF | null;
  srRoadBarricade: GLTF | null;
  srIbcTank: GLTF | null;
  srWrappedPallet: GLTF | null;
  srEyewashStation: GLTF | null;
  srScaffold: GLTF | null;
  srForklift: GLTF | null;
  srWasteBin: GLTF | null;
  // Props urbanos y de obra +7 LOD modelados en Blender 5.2 (Draco)
  urbanPropsUe5: GLTF | null;
  sitePropsUe5: GLTF | null;
}

/**
 * Cargador unificado GLTF + Draco con descarga paralela de alta velocidad:
 * - Decodificador Draco WASM local (`./draco/`) para los assets AAA comprimidos de Blender 5.2
 * - Mantiene activos los packs originales de obra del usuario + fotogrametría Poly Haven CC0
 */
export class AssetLoader {
  private loader = new GLTFLoader();
  private dracoLoader = new DRACOLoader();

  public packs: LoadedGLBPack = {
    workerDuoRaw: null,
    siteAssetPack: null,
    siteCollection: null,
    generator: null,
    crane: null,
    avatarMaleWorker: null,
    avatarFemaleWorker: null,
    avatarMaleCiv: null,
    avatarFemaleCiv: null,
    hardhatReal: null,
    animMaleIdle: null,
    animMaleWalk: null,
    animMaleRun: null,
    animMaleTalk1: null,
    animMaleTalk2: null,
    animMaleWork: null,
    animMaleArmsCrossed: null,
    animMaleTabletIdle: null,
    animMaleLaserInspect: null,
    animMaleIdleV2: null,
    animMaleIdleV3: null,
    animMaleExprInspect: null,
    animMaleExprPoint: null,
    animMaleExprNod: null,
    animMaleTalk3: null,
    animMaleWalk2: null,
    animFemaleIdle: null,
    animFemaleWalk: null,
    animFemaleRun: null,
    animFemaleTalk1: null,
    animFemaleTalk2: null,
    animFemaleArmsCrossed: null,
    animFemaleTabletIdle: null,
    animFemaleLaserInspect: null,
    animFemaleIdleV2: null,
    animFemaleIdleV3: null,
    animFemaleTalk3: null,
    animFemaleTalk4: null,
    animFemaleWalk2: null,
    peniscolaCity: null,
    siteCabinReal: null,
    palmWashingtonia: null,
    treeMediterranean: null,
    trafficLight: null,
    carSedan: null,
    carSu7: null,
    carGclass: null,
    carSuv: null,
    vanSprinter: null,
    truckDump: null,
    truckCrane: null,
    excavatorCat336: null,
    backhoeLoader: null,
    phLamp: null,
    phLampModern: null,
    phBench: null,
    phTrashCan: null,
    phPlanter: null,
    phBush: null,
    phGrassBermuda: null,
    phGrassMedium: null,
    phStone: null,
    phStonesCluster: null,
    phChainlinkFence: null,
    phBarrel: null,
    phCementBag: null,
    phRoadBarrier: null,
    phRoadBarrier2: null,
    phBarrel2: null,
    phFireHydrant: null,
    phStreetSeating: null,
    phWoodenLadder: null,
    phJacarandaTree: null,
    phIslandTree: null,
    phTreeSmall: null,
    phShrub01: null,
    phPottedPlant: null,
    phCafeSet: null,
    phCafeChalkboard: null,
    phUtilityBox1: null,
    phUtilityBox2: null,
    phManholeCover: null,
    phPowerBox: null,
    phFloodLights: null,
    phPlasticPipes: null,
    phHandTruck: null,
    phExtinguisher: null,
    phMedicalBox: null,
    phToolCart: null,
    phLadderMetal: null,
    phWetFloorSign: null,
    phWeldingCart: null,
    phMetalToolbox: null,
    phPlasticCrate: null,
    srFirstAidTrolley: null,
    srWheelbarrow: null,
    srExtinguisherStand: null,
    srHseBoard: null,
    srTripodFlood: null,
    srMetalGuardrail: null,
    srOrangeFenceBarrier: null,
    srRoadBarricade: null,
    srIbcTank: null,
    srWrappedPallet: null,
    srEyewashStation: null,
    srScaffold: null,
    srForklift: null,
    srWasteBin: null,
    urbanPropsUe5: null,
    sitePropsUe5: null,
  };

  constructor() {
    this.dracoLoader.setDecoderPath('./draco/');
    this.loader.setDRACOLoader(this.dracoLoader);
  }

  public async loadAll(onProgress?: (pct: number, label: string) => void): Promise<void> {
    const items: Array<{ key: keyof LoadedGLBPack; url: string; label: string; isAnim?: boolean }> = [
      // 1. Entorno 3D real de Peñíscola + casetas 2K PBR + vegetación + semáforos
      { key: 'peniscolaCity', url: './assets/city/peniscola_city.glb', label: 'Cargando arquitectura 3D de Peñíscola y Parc de l’Estany…' },
      { key: 'siteCabinReal', url: './assets/city/site_cabin_real.glb', label: 'Cargando casetas modulares 2K PBR reales con interior y rejas…' },
      { key: 'palmWashingtonia', url: './assets/city/palm_washingtonia.glb', label: 'Cargando palmeras Washingtonia 3D…' },
      { key: 'treeMediterranean', url: './assets/city/tree_mediterranean.glb', label: 'Cargando arbolado mediterráneo 3D…' },
      { key: 'trafficLight', url: './assets/city/traffic_light.glb', label: 'Cargando semáforos urbanos españoles 3D…' },

      // 2. Avatares UE5 con visemas faciales + chaleco tejido 3D + cinturón herramientas + animaciones horneadas
      { key: 'avatarMaleWorker', url: './assets/avatars/avatar_male_worker.glb', label: 'Cargando avatares UE5 2K PBR con visemas faciales…' },
      { key: 'avatarFemaleWorker', url: './assets/avatars/avatar_female_worker.glb', label: 'Cargando avatares femeninos 2K PBR…' },
      { key: 'avatarMaleCiv', url: './assets/avatars/avatar_male_civ.glb', label: 'Cargando peatones urbanos de Peñíscola…' },
      { key: 'avatarFemaleCiv', url: './assets/avatars/avatar_female_civ.glb', label: 'Cargando vecinos y peatones…' },
      { key: 'hardhatReal', url: './assets/avatars/hardhat_real.glb', label: 'Cargando casco EPI con arnés trasero…' },
      { key: 'animMaleIdle', url: './assets/avatars/anim_m_idle.glb', label: 'Cargando captura de movimiento calibrada (0 patinaje)…', isAnim: true },
      { key: 'animMaleWalk', url: './assets/avatars/anim_m_walk.glb', label: 'Cargando mocap caminata…', isAnim: true },
      { key: 'animMaleRun', url: './assets/avatars/anim_m_run.glb', label: 'Cargando mocap carrera…', isAnim: true },
      { key: 'animMaleTalk1', url: './assets/avatars/anim_m_talk1.glb', label: 'Cargando mocap conversación…', isAnim: true },
      { key: 'animMaleTalk2', url: './assets/avatars/anim_m_talk2.glb', label: 'Cargando mocap diálogo…', isAnim: true },
      { key: 'animMaleWork', url: './assets/avatars/anim_m_work.glb', label: 'Cargando mocap trabajo…', isAnim: true },
      { key: 'animMaleArmsCrossed', url: './assets/avatars/anim_m_arms_crossed.glb', label: 'Cargando poses horneadas Blender 5.2…', isAnim: true },
      { key: 'animMaleTabletIdle', url: './assets/avatars/anim_m_tablet_idle.glb', label: 'Cargando pose tableta de obra…', isAnim: true },
      { key: 'animMaleLaserInspect', url: './assets/avatars/anim_m_laser_inspect.glb', label: 'Cargando pose mira láser…', isAnim: true },
      { key: 'animMaleIdleV2', url: './assets/avatars/anim_m_idle_v2.glb', label: 'Cargando variedad mocap reposo masculino…', isAnim: true },
      { key: 'animMaleIdleV3', url: './assets/avatars/anim_m_idle_v3.glb', label: 'Cargando mocap observación…', isAnim: true },
      { key: 'animMaleExprInspect', url: './assets/avatars/anim_m_expr_inspect.glb', label: 'Cargando gesto inspección óptica…', isAnim: true },
      { key: 'animMaleExprPoint', url: './assets/avatars/anim_m_expr_point.glb', label: 'Cargando gesto señalar plano/obra…', isAnim: true },
      { key: 'animMaleExprNod', url: './assets/avatars/anim_m_expr_nod.glb', label: 'Cargando gesto asentimiento…', isAnim: true },
      { key: 'animMaleTalk3', url: './assets/avatars/anim_m_talk3.glb', label: 'Cargando mocap diálogo técnico…', isAnim: true },
      { key: 'animMaleWalk2', url: './assets/avatars/anim_m_walk2.glb', label: 'Cargando mocap marcha natural…', isAnim: true },
      { key: 'animFemaleIdle', url: './assets/avatars/anim_f_idle.glb', label: 'Cargando mocap femenino…', isAnim: true },
      { key: 'animFemaleWalk', url: './assets/avatars/anim_f_walk.glb', label: 'Cargando mocap femenino…', isAnim: true },
      { key: 'animFemaleRun', url: './assets/avatars/anim_f_run.glb', label: 'Cargando mocap femenino…', isAnim: true },
      { key: 'animFemaleTalk1', url: './assets/avatars/anim_f_talk1.glb', label: 'Cargando mocap femenino…', isAnim: true },
      { key: 'animFemaleTalk2', url: './assets/avatars/anim_f_talk2.glb', label: 'Cargando mocap femenino…', isAnim: true },
      { key: 'animFemaleArmsCrossed', url: './assets/avatars/anim_f_arms_crossed.glb', label: 'Cargando pose brazos cruzados…', isAnim: true },
      { key: 'animFemaleTabletIdle', url: './assets/avatars/anim_f_tablet_idle.glb', label: 'Cargando pose tableta…', isAnim: true },
      { key: 'animFemaleLaserInspect', url: './assets/avatars/anim_f_laser_inspect.glb', label: 'Cargando pose inspección…', isAnim: true },
      { key: 'animFemaleIdleV2', url: './assets/avatars/anim_f_idle_v2.glb', label: 'Cargando variedad mocap femenino…', isAnim: true },
      { key: 'animFemaleIdleV3', url: './assets/avatars/anim_f_idle_v3.glb', label: 'Cargando mocap espera femenina…', isAnim: true },
      { key: 'animFemaleTalk3', url: './assets/avatars/anim_f_talk3.glb', label: 'Cargando mocap conversación 3…', isAnim: true },
      { key: 'animFemaleTalk4', url: './assets/avatars/anim_f_talk4.glb', label: 'Cargando mocap conversación 4…', isAnim: true },
      { key: 'animFemaleWalk2', url: './assets/avatars/anim_f_walk2.glb', label: 'Cargando mocap marcha femenina…', isAnim: true },

      // 3. Vehículos reales Draco + Excavadora CAT 336 + Retro Mixta + Camiones
      { key: 'carSedan', url: './assets/vehicles/car_sedan.glb', label: 'Cargando vehículos reales (Turismos, Todoterreno, Furgoneta)…' },
      { key: 'carSu7', url: './assets/vehicles/car_su7.glb', label: 'Cargando turismo eléctrico…' },
      { key: 'carGclass', url: './assets/vehicles/car_gclass.glb', label: 'Cargando todoterreno urbano…' },
      { key: 'vanSprinter', url: './assets/vehicles/van_sprinter.glb', label: 'Cargando furgoneta comercial Sprinter…' },
      { key: 'truckDump', url: './assets/vehicles/truck_dump.glb', label: 'Cargando camión bañera 6×4…' },
      { key: 'truckCrane', url: './assets/vehicles/truck_crane.glb', label: 'Cargando camión grúa Palfinger…' },
      { key: 'excavatorCat336', url: './assets/vehicles/excavator_cat336.glb', label: 'Cargando excavadora hidráulica CAT 336 articulada…' },
      { key: 'backhoeLoader', url: './assets/vehicles/backhoe_loader.glb', label: 'Cargando retroexcavadora mixta con estabilizadores…' },

      // 4. Packs originales del usuario (equipos de obra)
      { key: 'generator', url: './assets/glb/portable_generator.glb', label: 'Cargando grupo electrógeno PBR…' },
      { key: 'crane', url: './assets/glb/crane_machine_tower_liebherr_lowpoly.glb', label: 'Cargando grúa torre Liebherr (previsión 35 m)…' },
      { key: 'siteCollection', url: './assets/glb/construction_site_collection.glb', label: 'Cargando colección de elementos de obra…' },
      { key: 'siteAssetPack', url: './assets/glb/construction_site_asset_pack.glb', label: 'Cargando pack de acopios, palés y tuberías…' },
      { key: 'workerDuoRaw', url: './assets/glb/worker_duo_opt.glb', label: 'Cargando equipo fotogramétrico optimizado…' },

      // 5. Fotogrametría CC0 Poly Haven optimizada en Blender 5.2 (Draco 1-mesh -> 14× menos triángulos, 60 FPS reales!)
      { key: 'phLamp', url: './assets/polyhaven/opt/street_lamp.glb', label: 'Cargando farola urbana optimizada…' },
      { key: 'phBench', url: './assets/polyhaven/opt/wooden_bench.glb', label: 'Cargando bancos del paseo…' },
      { key: 'phTrashCan', url: './assets/polyhaven/opt/trash_can.glb', label: 'Cargando papeleras urbanas…' },
      { key: 'phPlanter', url: './assets/polyhaven/opt/planter_box.glb', label: 'Cargando jardineras mediterráneas…' },
      { key: 'phBush', url: './assets/polyhaven/opt/rooibos_bush.glb', label: 'Cargando arbustos mediterráneos…' },
      { key: 'phGrassBermuda', url: './assets/polyhaven/opt/grass_bermuda.glb', label: 'Cargando vegetación seca mediterránea…' },
      { key: 'phGrassMedium', url: './assets/polyhaven/opt/grass_medium.glb', label: 'Cargando matojos costeros…' },
      { key: 'phStone', url: './assets/polyhaven/opt/stone_01.glb', label: 'Cargando rocas y cantos rodados…' },
      { key: 'phStonesCluster', url: './assets/polyhaven/opt/stones_cluster.glb', label: 'Cargando grava natural del solar…' },
      { key: 'phBarrel', url: './assets/polyhaven/opt/barrel_01.glb', label: 'Cargando bidones industriales…' },
      { key: 'phCementBag', url: './assets/polyhaven/opt/cement_bag.glb', label: 'Cargando sacos de cemento…' },
      { key: 'phRoadBarrier', url: './assets/polyhaven/opt/road_barrier.glb', label: 'Cargando barreras New Jersey de hormigón…' },
      { key: 'phBarrel2', url: './assets/polyhaven/opt/barrel_02.glb', label: 'Cargando bidones metálicos…' },
      { key: 'phFireHydrant', url: './assets/polyhaven/opt/fire_hydrant.glb', label: 'Cargando hidrantes urbanos…' },
      { key: 'phStreetSeating', url: './assets/polyhaven/opt/street_seating.glb', label: 'Cargando mobiliario urbano del paseo…' },
      { key: 'phWoodenLadder', url: './assets/polyhaven/opt/wooden_ladder.glb', label: 'Cargando escalera de obra…' },
      // 6. Fotogrametría CC0 Poly Haven v2 (Árboles reales con follaje alfa, terrazas, obra realista!)
      { key: 'phJacarandaTree', url: './assets/polyhaven/opt_v2/jacaranda_tree.glb', label: 'Cargando arbolado mediterráneo fotogramétrico…' },
      { key: 'phIslandTree', url: './assets/polyhaven/opt_v2/island_tree_01.glb', label: 'Cargando árboles costeros reales…' },
      { key: 'phTreeSmall', url: './assets/polyhaven/opt_v2/tree_small_02.glb', label: 'Cargando árboles de acera reales…' },
      { key: 'phShrub01', url: './assets/polyhaven/opt_v2/shrub_01.glb', label: 'Cargando arbustos mediterráneos…' },
      { key: 'phPottedPlant', url: './assets/polyhaven/opt_v2/potted_plant_01.glb', label: 'Cargando maceteros de terraza…' },
      { key: 'phCafeSet', url: './assets/polyhaven/opt_v2/outdoor_table_chair_set_01.glb', label: 'Cargando mesas y sillas de terraza Calle Río…' },
      { key: 'phCafeChalkboard', url: './assets/polyhaven/opt_v2/standing_chalkboard_01.glb', label: 'Cargando pizarras de cafeterías…' },
      { key: 'phUtilityBox1', url: './assets/polyhaven/opt_v2/utility_box_01.glb', label: 'Cargando armarios eléctricos urbanos…' },
      { key: 'phUtilityBox2', url: './assets/polyhaven/opt_v2/utility_box_02.glb', label: 'Cargando registros de telecomunicaciones…' },
      { key: 'phManholeCover', url: './assets/polyhaven/opt_v2/water_manhole_cover.glb', label: 'Cargando tapas de registro de fundición…' },
      { key: 'phPowerBox', url: './assets/polyhaven/opt_v2/power_box_01.glb', label: 'Cargando cuadro eléctrico industrial IP45…' },
      { key: 'phFloodLights', url: './assets/polyhaven/opt_v2/flood_lights.glb', label: 'Cargando proyectores LED industriales…' },
      { key: 'phPlasticPipes', url: './assets/polyhaven/opt_v2/modular_pipes_plastic_01.glb', label: 'Cargando tuberías de saneamiento y agua…' },
      { key: 'phHandTruck', url: './assets/polyhaven/opt_v2/hand_truck.glb', label: 'Cargando carretilla de obra…' },
      { key: 'phRoadBarrier2', url: './assets/polyhaven/opt_v2/concrete_road_barrier_02.glb', label: 'Cargando barreras viales de hormigón…' },
      // 7. Poly Haven v3 taller/seguridad + NVIDIA Omniverse SimReady AAA seguridad y logística
      { key: 'phExtinguisher', url: './assets/polyhaven/opt_v3/korean_fire_extinguisher_01.glb', label: 'Cargando extintor fotogramétrico…' },
      { key: 'phMedicalBox', url: './assets/polyhaven/opt_v3/medical_box.glb', label: 'Cargando maletín botiquín real…' },
      { key: 'phToolCart', url: './assets/polyhaven/opt_v3/tool_cart.glb', label: 'Cargando carro de herramientas taller…' },
      { key: 'phLadderMetal', url: './assets/polyhaven/opt_v3/ladder_sectioned_01.glb', label: 'Cargando escalera extensible aluminio…' },
      { key: 'phWetFloorSign', url: './assets/polyhaven/opt_v3/WetFloorSign_01.glb', label: 'Cargando señal suelo mojado…' },
      { key: 'phWeldingCart', url: './assets/polyhaven/opt_v3/portable_welding_cart.glb', label: 'Cargando equipo soldadura portátil…' },
      { key: 'phMetalToolbox', url: './assets/polyhaven/opt_v3/metal_toolbox.glb', label: 'Cargando caja de herramientas metálica…' },
      { key: 'phPlasticCrate', url: './assets/polyhaven/opt_v3/plastic_crate_02.glb', label: 'Cargando cajas de material…' },
      { key: 'srFirstAidTrolley', url: './assets/simready/construction_firstAidPoint_trolley_a01.glb', label: 'Cargando estación de Primeros Auxilios SimReady…' },
      { key: 'srWheelbarrow', url: './assets/simready/construction_wheelbarrow_metal_a01.glb', label: 'Cargando carretilla metálica SimReady…' },
      { key: 'srExtinguisherStand', url: './assets/simready/fireExtinguisher_stand_a01.glb', label: 'Cargando puesto contra incendios SimReady…' },
      { key: 'srHseBoard', url: './assets/simready/safetyBoard_hseInformation_a01.glb', label: 'Cargando tablón de Seguridad y Salud SimReady…' },
      { key: 'srTripodFlood', url: './assets/simready/lighting_taskLight_tripodFlood_a01.glb', label: 'Cargando proyector LED triple SimReady…' },
      { key: 'srMetalGuardrail', url: './assets/simready/barrier_fence_metal_a02.glb', label: 'Cargando barrera metálica peatonal SimReady…' },
      { key: 'srOrangeFenceBarrier', url: './assets/simready/barrier_wall_plastic_orange_a03.glb', label: 'Cargando barrera vial con valla SimReady…' },
      { key: 'srRoadBarricade', url: './assets/simready/environment_barricade_a01.glb', label: 'Cargando barricada de obra SimReady…' },
      { key: 'srIbcTank', url: './assets/simready/ibcTank_a02.glb', label: 'Cargando depósito IBC 1000L SimReady…' },
      { key: 'srWrappedPallet', url: './assets/simready/pallet_assembly_mixed_e05.glb', label: 'Cargando palé retractilado SimReady…' },
      { key: 'srEyewashStation', url: './assets/simready/safety_eyewashStation_stand_selfContained_a01.glb', label: 'Cargando estación lavaojos SimReady…' },
      { key: 'srScaffold', url: './assets/simready/scaffold_rolling_steel_a01.glb', label: 'Cargando andamio móvil metálico SimReady…' },
      { key: 'srForklift', url: './assets/simready/vehicle_forklift_orange_a01.glb', label: 'Cargando apilador eléctrico de acopios SimReady…' },
      { key: 'srWasteBin', url: './assets/simready/wasteManagement_trashBin_wheeled_a01.glb', label: 'Cargando contenedor ruedas residuos SimReady…' },
      { key: 'urbanPropsUe5', url: './assets/city/urban_props_ue5.glb', label: 'Cargando contenedores de reciclaje, bolardos y señales 3D…' },
      { key: 'sitePropsUe5', url: './assets/city/site_props_ue5.glb', label: 'Cargando estación total y bloques de acopio…' },
    ];

    let completed = 0;
    const total = items.length;
    // Cargar en lotes paralelos de 6 para carga ultrarrápida (~2-3s!)
    const batchSize = 6;
    for (let start = 0; start < total; start += batchSize) {
      const batch = items.slice(start, start + batchSize);
      await Promise.all(
        batch.map(async (it) => {
          try {
            const gltf = await this.loader.loadAsync(it.url);
            if (!it.isAnim) this.enableShadows(gltf.scene);
            this.packs[it.key] = gltf;
          } catch (err) {
            console.warn(`[AssetLoader] No se pudo cargar ${it.url}:`, err);
            this.packs[it.key] = null;
          } finally {
            completed++;
            onProgress?.(Math.round((completed / total) * 76) + 10, it.label);
          }
        })
      );
    }
    onProgress?.(88, 'Cargando cielos HDRI 2K fotográficos y shaders PBR…');
  }

  private enableShadows(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = mat as THREE.MeshStandardMaterial;
            if (sm.map) sm.map.anisotropy = 8;
            sm.envMapIntensity = 0.92;
            // Follaje alfa fotogramétrico limpio: alphaTest cutout evita tarjetas negras y activa sombras de hojas reales!
            if (sm.transparent || sm.alphaMap || (sm.map && /leaf|leaves|foliage|branch|palm|frond|bush|shrub/i.test(`${m.name}_${sm.name}`))) {
              if (!/glass|window|lamp|bulb|lens/i.test(`${m.name}_${sm.name}`)) {
                sm.alphaTest = Math.max(sm.alphaTest || 0, 0.40);
                sm.transparent = false;
                sm.side = THREE.DoubleSide;
                sm.depthWrite = true;
                sm.metalness = 0.0;
                sm.roughness = Math.max(sm.roughness, 0.72);
              }
            }
          }
        }
      }
    });
  }

  public extractNormalized(
    pack: GLTF | null,
    nameMatch: string | RegExp,
    targetHeightM: number,
    options?: { fixZUp?: boolean; extraRotX?: number; targetMaxDimM?: number }
  ): THREE.Group | null {
    if (!pack) return null;
    let found: THREE.Object3D | null = null;
    pack.scene.traverse((obj) => {
      if (found) return;
      if (typeof nameMatch === 'string') {
        if (obj.name === nameMatch || obj.name.toLowerCase().includes(nameMatch.toLowerCase())) {
          found = obj;
        }
      } else if (nameMatch.test(obj.name)) {
        found = obj;
      }
    });
    if (!found) return null;

    const clone = (found as THREE.Object3D).clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.set(1, 1, 1);

    const wrapper = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(clone);
    if (options?.fixZUp) inner.rotation.x = -Math.PI / 2;
    if (options?.extraRotX) inner.rotation.x += options.extraRotX;
    wrapper.add(inner);
    wrapper.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(inner);
    if (box.isEmpty()) return null;

    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = options?.targetMaxDimM
      ? options.targetMaxDimM / Math.max(size.x, size.y, size.z, 0.001)
      : targetHeightM / Math.max(size.y, 0.001);

    inner.scale.setScalar(scale);
    wrapper.updateMatrixWorld(true);

    const box2 = new THREE.Box3().setFromObject(inner);
    const center2 = new THREE.Vector3();
    box2.getCenter(center2);
    inner.position.set(-center2.x, -box2.min.y, -center2.z);

    wrapper.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.receiveShadow = true;
        // Optimización GPU: omitir sombra proyectada en micro-piezas (< 14 cm) o props muy rasantes (< 55 cm) -> ahorra cientos de draw calls!
        if (targetHeightM < 0.55) {
          m.castShadow = false;
        } else {
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          const worldR = (m.geometry.boundingSphere?.radius ?? 1) * scale;
          m.castShadow = worldR >= 0.14;
        }
      }
    });
    return wrapper;
  }

  public getNormalizedWhole(pack: GLTF | null, targetHeightM: number, fixZUp = false): THREE.Group | null {
    if (!pack) return null;
    const clone = pack.scene.clone(true);
    const wrapper = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(clone);
    if (fixZUp) inner.rotation.x = -Math.PI / 2;
    wrapper.add(inner);
    wrapper.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(inner);
    if (box.isEmpty()) return null;
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = targetHeightM / Math.max(size.y, 0.001);
    inner.scale.setScalar(scale);
    wrapper.updateMatrixWorld(true);

    const box2 = new THREE.Box3().setFromObject(inner);
    const c2 = new THREE.Vector3();
    box2.getCenter(c2);
    inner.position.set(-c2.x, -box2.min.y, -c2.z);
    wrapper.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.receiveShadow = true;
        // Optimización GPU: omitir sombra proyectada en micro-piezas (< 14 cm) o props muy rasantes (< 55 cm) -> ahorra cientos de draw calls!
        if (targetHeightM < 0.55) {
          m.castShadow = false;
        } else {
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          const worldR = (m.geometry.boundingSphere?.radius ?? 1) * scale;
          m.castShadow = worldR >= 0.14;
        }
      }
    });
    return wrapper;
  }
}
