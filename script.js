// script.js
const STATUS_MESSAGE_ELEMENT = document.getElementById('global-status-message');

// --- C CLI COMMUNICATION MOCK & STATE ---
STATUS_MESSAGE_ELEMENT.innerHTML = "💡 **Running in Simulation Mode:** The C backend logic is fully simulated in JavaScript to enable interactive execution in the browser.";

// Local state to simulate the C backend's memory and process data for the UI
let mockState = {
    totalFrames: 0,
    frameSizeKB: 0,
    processes: [], // [{ id, pages: [frameIndex, ...], faults, hits }]
    memory: [],    // [ {processId, pageId} or null, ... ]
    nextFreeFrame: 0, // For simple allocation logic
    simulationStep: 0,
};

/**
 * Executes a simulated C command and returns a JSON response.
 * This function mocks the entire C backend's behavior.
 */
async function runCProgram(command, args) {
    // console.warn(`Simulating C command: ${command} ${args.join(' ')}`);

    try {
        if (command === 'INIT') {
            const totalMemory = parseInt(args[0], 10);
            const frameSize = parseInt(args[1], 10);
            
            if (totalMemory <= 0 || frameSize <= 0 || totalMemory < frameSize) {
                throw new Error("Invalid memory configuration.");
            }
            
            mockState.totalFrames = Math.floor(totalMemory / frameSize);
            mockState.frameSizeKB = frameSize;
            mockState.processes = [];
            mockState.memory = new Array(mockState.totalFrames).fill(null);
            mockState.nextFreeFrame = 0;
            mockState.simulationStep = 0;

            return { 
                ok: true, 
                output: JSON.stringify({
                    ok: true,
                    message: "System initialized. Memory allocated.",
                    currentState: mockState 
                })
            };
        }
        
        if (command === 'RESET') {
             // Reset to the last initialized size
            mockState.processes = [];
            mockState.memory = new Array(mockState.totalFrames).fill(null);
            mockState.nextFreeFrame = 0;
            mockState.simulationStep = 0;
            return { 
                ok: true, 
                output: JSON.stringify({
                    ok: true,
                    message: "Simulation reset.",
                    currentState: mockState 
                })
            };
        }

        if (command === 'LOAD') {
            const processId = args[0];
            const fileSizeKB = parseInt(args[1], 10);
            
            // Prevent duplicate process IDs in the mock
            if (mockState.processes.some(p => p.id === processId)) {
                return { 
                    ok: true, // Treat as soft-success if already loaded
                    output: JSON.stringify({
                        ok: true,
                        message: `Process ${processId} was already loaded.`,
                        currentState: mockState
                    })
                };
            }

            const requiredPages = Math.ceil(fileSizeKB / mockState.frameSizeKB);
            
            const newProcess = {
                id: processId,
                pages: new Array(requiredPages).fill(-1),
                faults: 0,
                hits: 0,
                pageCount: requiredPages // Added for clarity
            };
            mockState.processes.push(newProcess);
            
            // Simulate initial allocation (best-effort load on start)
            let allocated = 0;
            for (let i = 0; i < requiredPages; i++) {
                if (mockState.nextFreeFrame < mockState.totalFrames) {
                    newProcess.pages[i] = mockState.nextFreeFrame;
                    mockState.memory[mockState.nextFreeFrame] = { processId, pageId: i };
                    mockState.nextFreeFrame++;
                    allocated++;
                } else {
                    break; // No more free frames
                }
            }
            
            return {
                ok: true,
                output: JSON.stringify({
                    ok: true,
                    message: `Process ${processId} loaded. Allocated ${allocated} frames.`,
                    currentState: mockState
                })
            };
        }
        
        if (command === 'STEP') {
            const processId = args[0];
            const pageId = parseInt(args[1], 10);
            const algorithm = args[2];
            
            const p = mockState.processes.find(pr => pr.id === processId);
            if (!p) throw new Error(`Process ${processId} not found during step.`);
            if (pageId >= p.pages.length) throw new Error(`Invalid page ID ${pageId} for process ${processId}.`);

            let frameIndex = p.pages[pageId];
            let action = 'fault';

            if (frameIndex !== -1) {
                // HIT
                action = 'hit';
                p.hits++;
                // Note: LRU logic update is skipped in mock for simplicity
            } else {
                // PAGE FAULT
                p.faults++;
                action = 'fault';
                
                let freeFrame = mockState.memory.findIndex(f => f === null);
                let victimFrame = -1;

                if (freeFrame === -1) {
                    // Memory Full: Find a victim (using simple FIFO replacement in mock)
                    if (algorithm === 'FIFO' || algorithm === 'LRU' || algorithm === 'Optimal') {
                        // Find the first allocated frame (simple FIFO-like replacement)
                        victimFrame = mockState.memory.findIndex(f => f !== null);
                        
                        if (victimFrame === -1) {
                             throw new Error("Internal Mock Error: Memory appears full but cannot find victim.");
                        }

                        // Unmap the victim's page table entry
                        const victimData = mockState.memory[victimFrame];
                        const victimProcess = mockState.processes.find(pr => pr.id === victimData.processId);
                        if (victimProcess && victimData.pageId < victimProcess.pages.length) {
                            victimProcess.pages[victimData.pageId] = -1; // Unmap
                        }
                        
                        frameIndex = victimFrame;
                    } 
                } else {
                    // Found a free frame
                    frameIndex = freeFrame;
                }
                
                // Load new page into the determined frame
                p.pages[pageId] = frameIndex;
                mockState.memory[frameIndex] = { processId, pageId };
                mockState.simulationStep++; 
            }
            
            return {
                ok: true,
                output: JSON.stringify({
                    ok: true,
                    message: "Simulation step executed.",
                    frame: frameIndex,
                    action: action, 
                    processId: processId,
                    pageId: pageId,
                    currentState: mockState
                })
            };
        }

        // Catch-all for unhandled commands
        return { ok: false, output: JSON.stringify({ error: `Unknown command: ${command}` }) };

    } catch (e) {
        console.error("Mock Simulation Error:", e);
        // Ensure the error message is returned in the expected JSON format
        return { ok: false, output: JSON.stringify({ error: `Mock logic failed: ${e.message}` }) };
    }
}
// --- END C CLI COMMUNICATION MOCK ---


// Global state and status elements
let isInitialized = false;
let processColors = {};
let colorIndex = 0;
const colors = ['#007bff', '#28a745', '#ffc107', '#17a2b8', '#dc3545', '#6f42c1', '#fd7e14', '#20c997'];
let simulationQueue = [];
let currentIndex = 0;


// === DOM Element References ===
const totalMemoryInput = document.getElementById('totalMemory');
const frameSizeInput = document.getElementById('frameSize');
const algorithmSelect = document.getElementById('algorithm');
const initBtn = document.getElementById('init-btn');
const fileInput = document.getElementById('file-input');
const stepBtn = document.getElementById('step-btn');
const resetBtn = document.getElementById('reset-btn');
const memoryGrid = document.getElementById('memory-grid');
const processList = document.getElementById('process-list');
const logList = document.getElementById('log');
const faultsSpan = document.getElementById('faults');
const hitsSpan = document.getElementById('hits');
const hitRatioSpan = document.getElementById('hit-ratio');
const pageTableBody = document.querySelector('#page-table tbody');
const pageTableContainer = document.getElementById('page-table');
const pageTableEmpty = document.getElementById('page-table-empty');


// ===============================================
// === Helper Functions for UI and Data ===
// ===============================================

function updateUIState(initialized, canStep = false) {
    isInitialized = initialized;
    // Can step only if initialized AND there are processes in the mock state
    stepBtn.disabled = !(initialized && mockState.processes.length > 0 && simulationQueue.length > currentIndex); 
    resetBtn.disabled = !initialized;
    initBtn.disabled = initialized;
    fileInput.disabled = !initialized;
    totalMemoryInput.disabled = initialized;
    frameSizeInput.disabled = initialized;
    algorithmSelect.disabled = initialized;
}

function updateStatistics(processStates) {
    let totalFaults = 0;
    let totalHits = 0;
    if (Array.isArray(processStates)) {
        processStates.forEach(p => {
            totalFaults += p.faults || 0;
            totalHits += p.hits || 0;
        });
    }
    
    const totalAccesses = totalFaults + totalHits;
    const hitRatio = totalAccesses > 0 ? (totalHits / totalAccesses * 100).toFixed(2) : 0;
    
    faultsSpan.textContent = totalFaults;
    hitsSpan.textContent = totalHits;
    hitRatioSpan.textContent = `${hitRatio}%`;
}


function renderPageTable(pageTable, currentPageId, action) {
    pageTableBody.innerHTML = '';
    
    if (!pageTable || pageTable.length === 0) {
        pageTableContainer.style.display = 'none';
        pageTableEmpty.style.display = 'block';
        return;
    }
    
    pageTableContainer.style.display = 'table';
    pageTableEmpty.style.display = 'none';

    pageTable.forEach((frameIndex, pageId) => {
        const row = pageTableBody.insertRow();
        row.dataset.pageId = pageId;
        
        const inMemory = frameIndex !== -1;
        let statusText = inMemory ? `F${frameIndex}` : 'Not Loaded';
        let statusClass = inMemory ? 'status-hit' : 'status-fault';

        // Page Index
        row.insertCell().textContent = pageId; 
        
        // Frame Index/Status
        const frameCell = row.insertCell();
        frameCell.textContent = statusText;
        frameCell.classList.add(statusClass);
        
        // Status indicator
        row.insertCell().textContent = inMemory ? 'In Memory' : 'Swapped Out';


        // Highlight the row if it's the page being accessed in this step
        if (pageId === currentPageId) {
            row.classList.add('current-access');
            
            const statusCell = row.cells[1];
            statusCell.classList.remove('status-hit', 'status-fault');
            
            if (action === 'hit') {
                statusCell.textContent = `F${frameIndex}`;
                statusCell.classList.add('status-hit');
            } else if (action === 'fault') {
                // Show the frame it was loaded into
                statusCell.textContent = `F${frameIndex} (Loaded)`; 
                statusCell.classList.add('status-fault');
            }
        }
    });
}


function renderMemoryGrid(memoryState) {
    memoryGrid.innerHTML = '';
    
    if (!memoryState || memoryState.length === 0) {
        memoryGrid.innerHTML = '<div class="empty-state">Initialize the system to see memory frames.</div>';
        return;
    }

    memoryState.forEach((frame, index) => {
        const frameDiv = document.createElement('div');
        frameDiv.classList.add('frame');
        frameDiv.dataset.frameIndex = index;
        
        const indexSpan = document.createElement('span');
        indexSpan.classList.add('frame-index');
        indexSpan.textContent = `F${index}`;
        frameDiv.appendChild(indexSpan);

        if (frame && frame.processId) {
            frameDiv.classList.add('filled');
            
            frameDiv.style.backgroundColor = processColors[frame.processId] || '#28a745';
            
            const pidDisplay = frame.processId.length > 5 ? frame.processId.slice(0, 5) + '...' : frame.processId;
            
            const contentDiv = document.createElement('div');
            contentDiv.classList.add('frame-content');
            contentDiv.innerHTML = `P:${pidDisplay}<br>Pg:${frame.pageId}`;
            frameDiv.appendChild(contentDiv);

        }
        memoryGrid.appendChild(frameDiv);
    });
}

function logEvent(type, message) {
    const li = document.createElement('li');
    li.textContent = message;
    li.classList.add(type); 
    
    const emptyState = logList.querySelector('.empty-state');
    if (emptyState) emptyState.remove();

    // Limit log size to 20 entries for performance
    while (logList.children.length > 20) {
        logList.removeChild(logList.lastChild);
    }
    logList.prepend(li);
}

function findProcessById(processes, processId) {
    if (!Array.isArray(processes)) return null;
    return processes.find(p => p.id === processId);
}

function updateVisualization(result, currentState, stepInfo) {
    renderMemoryGrid(currentState.memory);
    updateStatistics(currentState.processes);
    
    // NEW: Update Page Table
    const currentProcess = findProcessById(currentState.processes, stepInfo.processId);
    if (currentProcess) {
        renderPageTable(
            currentProcess.pages, 
            stepInfo.pageId, 
            result.action
        );
    }
    
    let logMessage = `Step ${currentIndex + 1}: P "${stepInfo.processId}" requests Page "${stepInfo.pageId}".`;
    
    document.querySelectorAll('.frame').forEach(f => f.classList.remove('highlighted', 'replaced'));
    
    const targetFrame = memoryGrid.children[result.frame];
    
    if (result.action === 'fault') {
        logMessage += ` 💥 PAGE FAULT!`;
        logMessage += ` Loaded into frame F${result.frame}.`;
            
        if (targetFrame) {
            targetFrame.classList.add('highlighted');
            setTimeout(() => targetFrame.classList.remove('highlighted'), 1000);
        }
    } else {
        logMessage += ` ✅ HIT! Page found at Frame ${result.frame}.`;
        
        if (targetFrame) {
            targetFrame.classList.add('highlighted');
            setTimeout(() => targetFrame.classList.remove('highlighted'), 1000);
        }
    }

    logEvent(result.action, logMessage);
}


// ===============================================
// === Core Simulation Functions (CLI Calls) ===
// ===============================================

async function sendCLICommand(command, args) {
    STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#4a90e2';
    STATUS_MESSAGE_ELEMENT.textContent = `Executing simulation command: ${command}`;
    
    try {
        // Run the mock C program function
        const response = await runCProgram(command, args);

        if (!response.ok) {
             STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
             STATUS_MESSAGE_ELEMENT.textContent = `Simulation Failed. See console for details.`;
             const result = JSON.parse(response.output);
             console.error("Simulation Error:", result.error || response.output);
             return null;
        }

        const result = JSON.parse(response.output);
        if (result.error && result.ok !== true) { // Explicitly check if it's an error response
             STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
             STATUS_MESSAGE_ELEMENT.textContent = `Simulation Error: ${result.error}`;
             return null;
        }

        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#27ae60';
        STATUS_MESSAGE_ELEMENT.textContent = result.message || `Command ${command} executed successfully.`;
        return result;

    } catch (error) {
        console.error('Simulation Bridge Failure:', error);
        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
        STATUS_MESSAGE_ELEMENT.textContent = `CRITICAL FAILURE: ${error.message}`;
        return null;
    }
}


async function initSimulator() {
    const totalMemory = parseInt(totalMemoryInput.value, 10);
    const frameSize = parseInt(frameSizeInput.value, 10);

    if (totalMemory <= 0 || frameSize <= 0 || totalMemory < frameSize) {
        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
        STATUS_MESSAGE_ELEMENT.textContent = "Invalid input. Total memory must be greater than or equal to frame size.";
        return;
    }
    
    // Reset local state
    logList.innerHTML = '<p class="empty-state">Run simulation steps to see log entries.</p>';
    processList.innerHTML = '<p class="empty-state">No processes loaded. Upload files to begin simulation.</p>';
    updateStatistics([]);
    processColors = {};
    colorIndex = 0;
    simulationQueue = [];
    currentIndex = 0;
    
    // NEW: Clear page table display
    pageTableBody.innerHTML = '';
    pageTableContainer.style.display = 'none';
    pageTableEmpty.style.display = 'block';
    
    const result = await sendCLICommand('INIT', [totalMemory.toString(), frameSize.toString()]);
    
    if (result && result.ok) {
        // Use the returned state (which is the mockState)
        renderMemoryGrid(result.currentState.memory);
        logEvent('load', `System initialized: ${totalMemory} KB total, ${frameSize} KB frames.`);
        updateUIState(true, false);
    } else {
         updateUIState(false);
    }
}

// Helper to generate the random reference queue
function generateQueue() {
    // Only generate queue if there are processes loaded
    if (mockState.processes.length === 0) return [];
    
    const PROCESSES_TO_GENERATE = 30; 
    const newQueue = [];
    
    for (let i = 0; i < PROCESSES_TO_GENERATE; i++) {
        // Pick a random process
        const randomProcessIndex = Math.floor(Math.random() * mockState.processes.length);
        const targetProcess = mockState.processes[randomProcessIndex];
        
        // Ensure the page ID is valid for the chosen process
        if (targetProcess && targetProcess.pageCount > 0) {
            const randomPageId = Math.floor(Math.random() * targetProcess.pageCount);
            newQueue.push({ processId: targetProcess.id, pageId: randomPageId });
        }
    }
    return newQueue; 
}


async function loadProcesses(event) {
    if (!isInitialized) {
        STATUS_MESSAGE_ELEMENT.style.backgroundColor = '#e74c3c';
        STATUS_MESSAGE_ELEMENT.textContent = "Error: Please initialize the memory system first.";
        return;
    }
    
    const files = event.target.files;
    if (files.length === 0) return;
    
    // Reset queue and colors when new files are loaded
    processColors = {};
    colorIndex = 0;
    simulationQueue = []; 
    currentIndex = 0;

    // We must reset the mock state's processes array and memory before loading new ones
    // This simulates a hard restart of the processes
    mockState.processes = [];
    mockState.memory = new Array(mockState.totalFrames).fill(null);
    mockState.nextFreeFrame = 0;
    
    processList.innerHTML = ''; 
    stepBtn.disabled = true;
    
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        
        const fileSizeKB = Math.ceil(file.size / 1024); 
        const rawProcessId = file.name.split('.')[0].replace(/[^a-zA-Z0-9_]/g, ''); 
        const processId = rawProcessId || `P${i+1}`;

        if (!processColors[processId]) {
            processColors[processId] = colors[colorIndex % colors.length];
            colorIndex++;
        }

        // Call C backend to LOAD (Simulated)
        const result = await sendCLICommand('LOAD', [processId, fileSizeKB.toString()]);

        const li = document.createElement('li');
        li.textContent = `P: ${processId}, Size: ${fileSizeKB} KB`;
        li.style.color = processColors[processId];
        processList.appendChild(li);


        if (result && result.ok) {
            renderMemoryGrid(result.currentState.memory);
            
            const currentProcess = findProcessById(result.currentState.processes, processId);
            const pageCount = currentProcess ? currentProcess.pageCount : '?';
            
            logEvent('load', `Process P:${processId} allocated ${pageCount} pages.`);
        } else {
            li.textContent += " (Allocation Failed)";
            li.style.color = 'var(--error-color)';
        }
    }
    
    event.target.value = null; // Reset file input

    // Generate the queue now that processes are loaded
    simulationQueue = generateQueue();
    updateUIState(true, simulationQueue.length > 0); 
    if (simulationQueue.length > 0) {
        logEvent('load', `Generated new reference queue of ${simulationQueue.length} accesses.`);
    }
}


function stepSimulation() {
    stepBtn.disabled = true; 
    const algorithm = algorithmSelect.value;
    
    if (currentIndex >= simulationQueue.length) {
        logEvent('finish', 'Simulation complete. Reset or upload new files to start a new simulation run.');
        updateUIState(true, false);
        return;
    }

    const { processId, pageId } = simulationQueue[currentIndex];
    
    // --- 1. Prepare CLI Arguments for STEP ---
    const args = [processId, pageId.toString(), algorithm];
    
    // NOTE: Optimal algorithm queue arguments are complex to mock and skip for browser simplicity.
    // The mock uses simple FIFO logic regardless of the algorithm for frame replacement.

    // --- 2. Call C backend (Simulated) ---
    sendCLICommand('STEP', args)
    .then(data => {
        if (!data || !data.ok || data.error) return;
        
        // Use the returned data structure which contains the action and currentState
        updateVisualization(data, data.currentState, {
            processId: data.processId,
            pageId: data.pageId,
            step: currentIndex + 1,
        });

        currentIndex++;

    })
    .finally(() => {
        setTimeout(() => {
            if (isInitialized && currentIndex < simulationQueue.length) {
                stepBtn.disabled = false; 
            } else if (currentIndex >= simulationQueue.length) {
                logEvent('finish', 'Simulation sequence finished.');
            }
        }, 500); 
    });
}


function resetSimulation() {
    // This calls the C backend RESET command (simulated)
    sendCLICommand('RESET', [])
    .then(result => {
        if (result && result.ok) {
            // Reset local UI state to match the clean C state
            logList.innerHTML = '<p class="empty-state">Run simulation steps to see log entries.</p>';
            processList.innerHTML = '<p class="empty-state">No processes loaded. Upload files to begin simulation.</p>';
            pageTableBody.innerHTML = '';
            pageTableContainer.style.display = 'none';
            pageTableEmpty.style.display = 'block';
            updateStatistics([]);
            
            // Clear the process state and reference queue
            processColors = {};
            simulationQueue = [];
            currentIndex = 0;
            
            renderMemoryGrid(result.currentState.memory);
            logEvent('load', 'Simulation reset. Ready for new processes.');
            updateUIState(true, false); // Initialized but cannot step yet
        }
    });
}


// ===============================================
// === Event Listeners ===
// ===============================================
initBtn.addEventListener('click', initSimulator);
fileInput.addEventListener('change', loadProcesses);
stepBtn.addEventListener('click', stepSimulation);
resetBtn.addEventListener('click', resetSimulation);

document.addEventListener('DOMContentLoaded', () => {
    const fileDropArea = document.querySelector('.file-drop-area');
    if(fileDropArea) {
        fileDropArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            fileDropArea.classList.add('dragover');
        });
        fileDropArea.addEventListener('dragleave', (e) => {
            e.preventDefault();
            fileDropArea.classList.remove('dragover');
        });
        fileDropArea.addEventListener('drop', (e) => {
            e.preventDefault();
            fileInput.files = e.dataTransfer.files;
            fileInput.dispatchEvent(new Event('change'));
        });
    }
    
    STATUS_MESSAGE_ELEMENT.textContent = 'Configure settings and click "Initialize Memory System" to start the simulation.';
});
