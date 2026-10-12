import sharp from 'sharp';
import fs from 'node:fs/promises';
const source = await fs.readFile('public/icon.svg');
for (const [density,size] of [['mdpi',48],['hdpi',72],['xhdpi',96],['xxhdpi',144],['xxxhdpi',192]]) {
 for(const name of ['ic_launcher','ic_launcher_round'])await sharp(source).resize(size,size).png().toFile(`android/app/src/main/res/mipmap-${density}/${name}.png`);
}
await sharp(source).resize(1024,1024).flatten({background:'#7256ee'}).png().toFile('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
await sharp(source).resize(512,512).png().toFile('public/icon.png');
const mark = await sharp(source).resize(320,320).png().toBuffer();
const splash = await sharp({create:{width:2732,height:2732,channels:4,background:'#f7f8fa'}}).composite([{input:mark,gravity:'centre'}]).png().toBuffer();
for(const file of ['splash-2732x2732.png','splash-2732x2732-1.png','splash-2732x2732-2.png'])await fs.writeFile('ios/App/App/Assets.xcassets/Splash.imageset/'+file,splash);
