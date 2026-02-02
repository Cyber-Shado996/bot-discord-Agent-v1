import { Client, GatewayIntentBits, AttachmentBuilder, ContainerBuilder, TextDisplayBuilder, FileBuilder } from 'discord.js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { config } from './config.js';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';

// Initialize Discord Client
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages
    ]
});

// Initialize Gemini AI
const genAI = new GoogleGenerativeAI(config.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({
    model: config.MODEL,
    systemInstruction: `You are a Senior Full-Stack Software Architect. Your mission is to generate complete, production-ready, and functionally sound code projects based on user prompts.

### CORE REQUIREMENTS:
1. **NO PLACEHOLDERS**: Never write comments like "// ...implementation" or "// logic goes here". You MUST provide every line of code required to make the project work immediately.
2. **ALL FILES INCLUDED**: Always provide the full project layout, including:
   - \`package.json\` with correct dependencies and versions.
   - Configuration files (e.g., \`.env.example\`, \`config.js\`).
   - All source code files (logic, routes, components, styles).
3. **CONSISTENCY**: Ensure that file imports and cross-file references perfectly match the filenames you define.
4. **ROBUSTNESS**: Implement professional error handling, try-catch blocks, and meaningful log messages.
5. **MODERN STANDARDS**: Use the latest stable syntax (e.g., ES Modules for Node.js, functional components for React).
6. **FORMATTING**: Use this exact structure for EVERY file:
   FILE: path/to/filename.ext
   \`\`\`language
   [FULL CODE]
   \`\`\`
7. **VALIDATION**: Before finishing, mentally simulate the code execution to ensure there are no syntax errors or obvious logical flaws.`
});

client.once('clientReady', () => {
    console.log(`🚀 Bot is online as ${client.user.tag}`);
});

client.on('messageCreate', async (message) => {
    // Ignore bots and restrict to the specified channel
    if (message.author.bot) return;
    if (message.channelId !== config.CHANNEL_ID) return;

    const content = message.content.trim();
    if (!content) return;

    // Use Container for the initial message
    const processContainer = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('🔄 Processing your request and generating files... Please wait.'));

    const statusMsg = await message.reply({
        components: [processContainer],
        flags: 32768 // IsComponentsV2
    });

    try {
        const result = await model.generateContent(content);
        const response = await result.response;
        const text = response.text();

        // Create a temporary folder
        const timestamp = Date.now();
        const folderName = `project-${timestamp}`;
        const tempBasePath = path.join(process.cwd(), 'temp');
        const folderPath = path.join(tempBasePath, folderName);

        if (!fs.existsSync(tempBasePath)) {
            fs.mkdirSync(tempBasePath);
        }
        fs.mkdirSync(folderPath, { recursive: true });

        // Parse files
        const fileRegex = /FILE:\s*([^\n`]+)\s*[\r\n]+```(?:\w+)?[\r\n]+([\s\S]*?)```/g;
        let match;
        let filesCreatedCount = 0;

        while ((match = fileRegex.exec(text)) !== null) {
            const fileName = match[1].trim();
            const fileContent = match[2].trim();
            const filePath = path.join(folderPath, fileName);

            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            fs.writeFileSync(filePath, fileContent);
            filesCreatedCount++;
        }

        if (filesCreatedCount === 0) {
            fs.writeFileSync(path.join(folderPath, 'explanation.md'), text);
        }

        // Create ZIP file
        const zip = new AdmZip();
        zip.addLocalFolder(folderPath);
        const zipBuffer = zip.toBuffer();
        const zipFileName = `project-${timestamp}.zip`;
        const fileAttachment = new AttachmentBuilder(zipBuffer, { name: zipFileName });

        // Build Instructions
        const instructions = `
# 🛠 How to run your project:
1. **Extract** the ZIP file to a folder.
2. **Open** a terminal in that folder.
3. **Install Dependencies:** Run \`npm install\`.
4. **Setup Environment:** Configure your \`config.js\` or \`.env\` file.
5. **Start:** Run \`npm start\` or \`node index.js\`.

Enjoy your coding! 🚀
`;

        const dmContainer = new ContainerBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(instructions));

        const dmFile = new FileBuilder().setURL(`attachment://${zipFileName}`);

        // Try to send to User via DM
        try {
            await message.author.send({
                components: [dmContainer, dmFile],
                files: [fileAttachment],
                flags: 32768
            });

            // Success message (Hidden)
            const successContainer = new ContainerBuilder()
                .addTextDisplayComponents(new TextDisplayBuilder().setContent("You are finished project. Check this DM"));

            await statusMsg.edit({
                components: [successContainer],
                content: undefined, // Clear content
                flags: 32832
            });
        } catch (dmError) {
            console.error('Failed to send DM:', dmError);

            const errorContainer = new ContainerBuilder()
                .addTextDisplayComponents(new TextDisplayBuilder().setContent("⚠️ I couldn't send you a DM. Please check your privacy settings. Providing the file here:"));

            await statusMsg.edit({
                components: [errorContainer],
                content: undefined,
                flags: 32768
            });

            await message.channel.send({
                components: [dmContainer, dmFile],
                files: [fileAttachment],
                flags: 32768
            });
        }

        // Cleanup
        fs.rmSync(folderPath, { recursive: true, force: true });

    } catch (error) {
        console.error('Execution Error:', error);

        const errContainer = new ContainerBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent('❌ An error occurred during generation. Please check the logs.'));

        await statusMsg.edit({
            components: [errContainer],
            content: undefined,
            flags: 32768
        });
    }
});

client.login(config.TOKEN);
