const createShaderInput = ({ canvas, shaderStartTime, getPlaybackFrame }) => {
        const mouse = {
            isDown: false,
            pointerId: null,
            x: -1,
            y: -1,
            clickX: -1,
            clickY: -1
        };

        function updateMousePosition(event) {
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / Math.max(rect.width, 1);
            const scaleY = canvas.height / Math.max(rect.height, 1);
            mouse.x = Math.min(Math.max((event.clientX - rect.left) * scaleX, 0), canvas.width);
            mouse.y = Math.min(Math.max((event.clientY - rect.top) * scaleY, 0), canvas.height);
        }

        function handlePointerDown(event) {
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            mouse.isDown = true;
            mouse.pointerId = event.pointerId;
            updateMousePosition(event);
            mouse.clickX = mouse.x;
            mouse.clickY = mouse.y;
            try { canvas.setPointerCapture(event.pointerId); } catch { /* Pointer capture is best-effort. */ }
        }
        function handlePointerMove(event) {
            if (mouse.isDown && event.pointerId === mouse.pointerId) updateMousePosition(event);
        }
        function handlePointerUp(event) {
            if (event.pointerId !== mouse.pointerId) return;
            updateMousePosition(event);
            mouse.isDown = false;
            mouse.pointerId = null;
        }
        function handleLostPointerCapture(event) {
            if (event.pointerId !== mouse.pointerId) return;
            mouse.isDown = false;
            mouse.pointerId = null;
        }

        canvas.addEventListener("pointerdown", handlePointerDown);
        canvas.addEventListener("pointermove", handlePointerMove);
        canvas.addEventListener("pointerup", handlePointerUp);
        canvas.addEventListener("pointercancel", handlePointerUp);
        canvas.addEventListener("lostpointercapture", handleLostPointerCapture);

        const uniformData = new ArrayBuffer(64);
        const uniformFloats = new Float32Array(uniformData);
        const uniformUint32 = new Uint32Array(uniformData);

        function updateUniforms(timestamp) {
            uniformFloats[0] = (timestamp - shaderStartTime) / 1000;
            uniformFloats[4] = canvas.width;
            uniformFloats[5] = canvas.height;
            uniformFloats[6] = canvas.width / canvas.height;
            uniformFloats[8] = mouse.isDown ? mouse.x : -1;
            uniformFloats[9] = mouse.isDown ? mouse.y : -1;
            uniformFloats[10] = mouse.clickX;
            uniformFloats[11] = mouse.clickY;
            uniformUint32[12] = playbackFrame;
        }

    function destroy() {
        canvas.removeEventListener("pointerdown", handlePointerDown);
        canvas.removeEventListener("pointermove", handlePointerMove);
        canvas.removeEventListener("pointerup", handlePointerUp);
        canvas.removeEventListener("pointercancel", handlePointerUp);
        canvas.removeEventListener("lostpointercapture", handleLostPointerCapture);
    }

    return { uniformData, updateUniforms, destroy };
};
