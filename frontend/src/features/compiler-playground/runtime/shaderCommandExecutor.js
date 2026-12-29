const createShaderCommandExecutor = ({ device, commands, resources, uniformData }) => {
    const { buffers, bindGroups, pipelines, getEntry, textureObject } = resources;
        function setPassBindGroups(pass, command) {
            (command.bind || []).forEach((name, index) => {
                const bindGroup = bindGroups.get(name);
                if (!bindGroup) throw new Error('Bind group "' + name + '" was not created.');
                pass.setBindGroup(index, bindGroup);
            });
        }

        function executeCommandBuffer() {
            let encoder = null;
            const flush = () => {
                if (!encoder) return;
                device.queue.submit([encoder.finish({ label: "WGSL Preview Command Segment" })]);
                encoder = null;
            };
            const getEncoder = () => {
                if (!encoder) encoder = device.createCommandEncoder({ label: "WGSL Preview Command Encoder" });
                return encoder;
            };

            for (const command of commands) {
                const config = command.config;
                switch (command.kind) {
                    case "writeBuffer": {
                        // Queue writes are not encoder commands: submit preceding work first.
                        flush();
                        const destination = buffers.get(config.dst);
                        const data = config.data === "$uniforms" ? uniformData : new Float32Array(config.data);
                        device.queue.writeBuffer(destination, config.offset || 0, data);
                        break;
                    }
                    case "copyBuffer": {
                        const source = buffers.get(config.src);
                        const destination = buffers.get(config.dst);
                        const sourceSize = getEntry(config.src, "buffer").config.size;
                        const destinationSize = getEntry(config.dst, "buffer").config.size;
                        const sourceOffset = config.srcOffset || 0;
                        const destinationOffset = config.dstOffset || 0;
                        const size = config.size === undefined
                            ? Math.min(sourceSize - sourceOffset, destinationSize - destinationOffset)
                            : config.size;
                        getEncoder().copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size);
                        break;
                    }
                    case "computePass": {
                        const pipeline = pipelines.get(config.pipeline);
                        const pass = getEncoder().beginComputePass({ label: command.label });
                        pass.setPipeline(pipeline);
                        setPassBindGroups(pass, config);
                        pass.dispatchWorkgroups(config.workgroups[0], config.workgroups[1], config.workgroups[2]);
                        pass.end();
                        break;
                    }
                    case "renderPass": {
                        const colorAttachments = config.attachments.map(attachment => {
                            const clear = attachment.clearValue || [0, 0, 0, 1];
                            return {
                                view: textureObject(attachment.view).createView(),
                                clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
                                loadOp: attachment.loadOp || "clear",
                                storeOp: attachment.storeOp || "store"
                            };
                        });
                        const pass = getEncoder().beginRenderPass({
                            label: command.label,
                            colorAttachments
                        });
                        pass.setPipeline(pipelines.get(config.pipeline));
                        setPassBindGroups(pass, config);

                        (config.buffers || []).forEach((name, index) => {
                            pass.setVertexBuffer(index, buffers.get(name));
                        });

                        const draw = config.draw;
                        if (config.indexBuffer) {
                            const index = config.indexBuffer;
                            pass.setIndexBuffer(
                                buffers.get(index.buffer),
                                index.format,
                                index.offset || 0,
                                index.size
                            );
                        }

                        if (typeof draw !== "number" && "indexCount" in draw) {
                            pass.drawIndexed(
                                draw.indexCount,
                                draw.instanceCount === undefined ? 1 : draw.instanceCount,
                                draw.firstIndex || 0,
                                draw.baseVertex || 0,
                                draw.firstInstance || 0
                            );
                        } else {
                            pass.draw(
                                typeof draw === "number" ? draw : draw.vertexCount,
                                typeof draw === "number" || draw.instanceCount === undefined ? 1 : draw.instanceCount,
                                typeof draw === "number" ? 0 : draw.firstVertex || 0,
                                typeof draw === "number" ? 0 : draw.firstInstance || 0
                            );
                        }

                        pass.end();
                        break;
                    }
                }
            }

            flush();
        }

    return { executeCommandBuffer };
};
